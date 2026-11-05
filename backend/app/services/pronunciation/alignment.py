from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence

from .phonemes import (
    CATEGORY_PRIORITY,
    CATEGORY_SEVERITY,
    ISSUE_TIPS,
    ed_ending_tip,
    is_consonant,
    is_vowel,
    phones_equal,
)


@dataclass
class ExpectedWord:
    index: int
    word: str
    phones: List[str]


@dataclass
class AlignmentOp:
    kind: str
    expected_pos: int
    heard_pos: Optional[int]
    expected: Optional[str]
    heard: Optional[str]
    word_index: Optional[int] = None


@dataclass
class WordScore:
    index: int
    word: str
    score: int
    expected_phones: List[str]
    heard_phones: List[str]
    issues: List[Dict] = field(default_factory=list)


@dataclass
class AlignmentResult:
    words: List[WordScore]
    overall_score: int
    issues: List[Dict]


def _align_sequences(
    expected: Sequence[str], heard: Sequence[str]
) -> List[AlignmentOp]:
    n = len(expected)
    m = len(heard)
    dp = [[0] * (m + 1) for _ in range(n + 1)]

    for i in range(1, n + 1):
        dp[i][0] = i
    for j in range(1, m + 1):
        dp[0][j] = j

    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cost = 0 if phones_equal(expected[i - 1], heard[j - 1]) else 1
            dp[i][j] = min(
                dp[i - 1][j - 1] + cost,
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
            )

    ops: List[AlignmentOp] = []
    i, j = n, m
    while i > 0 or j > 0:
        if i > 0 and j > 0:
            cost = 0 if phones_equal(expected[i - 1], heard[j - 1]) else 1
            if dp[i][j] == dp[i - 1][j - 1] + cost:
                ops.append(
                    AlignmentOp(
                        kind="match" if cost == 0 else "sub",
                        expected_pos=i - 1,
                        heard_pos=j - 1,
                        expected=expected[i - 1],
                        heard=heard[j - 1],
                    )
                )
                i -= 1
                j -= 1
                continue
        if i > 0 and dp[i][j] == dp[i - 1][j] + 1:
            ops.append(
                AlignmentOp(
                    kind="del",
                    expected_pos=i - 1,
                    heard_pos=None,
                    expected=expected[i - 1],
                    heard=None,
                )
            )
            i -= 1
            continue
        if j > 0 and dp[i][j] == dp[i][j - 1] + 1:
            ops.append(
                AlignmentOp(
                    kind="ins",
                    expected_pos=i,
                    heard_pos=j - 1,
                    expected=None,
                    heard=heard[j - 1],
                )
            )
            j -= 1
            continue
        break

    ops.reverse()
    return ops


def _word_for_insertion(
    expected_pos: int,
    heard_phone: str,
    active_words: List[ExpectedWord],
    word_of: List[int],
) -> Optional[int]:
    if not active_words:
        return None

    previous = word_of[expected_pos - 1] if expected_pos > 0 else None
    following = word_of[expected_pos] if expected_pos < len(word_of) else None

    if previous is not None and (following is None or previous != following):
        previous_word = active_words[previous]
        if (
            is_vowel(heard_phone)
            and previous_word.phones
            and is_consonant(previous_word.phones[-1])
        ):
            return previous_word.index
        if following is not None:
            return active_words[following].index
        return previous_word.index

    if previous is not None:
        return active_words[previous].index
    if following is not None:
        return active_words[following].index
    return None


def _detect_issue(
    word: ExpectedWord,
    start_pos: int,
    ops: List[AlignmentOp],
    heard_phones: List[str],
    score: int,
) -> Optional[Dict]:
    word_ops = [op for op in ops if op.word_index == word.index]
    if not word_ops:
        return None

    expected = word.phones
    lower_word = word.word.lower()
    candidates: List[str] = []

    def relative_pos(op: AlignmentOp) -> int:
        return op.expected_pos - start_pos

    for op in word_ops:
        if op.expected == "θ" and (op.kind == "del" or not phones_equal(op.heard or "", "θ")):
            candidates.append("th_voiceless")
        if op.expected == "ð" and (op.kind == "del" or not phones_equal(op.heard or "", "ð")):
            candidates.append("th_voiced")

        if op.kind == "sub":
            heard = op.heard or ""
            if op.expected == "ɪ" and heard in {"i", "iː"}:
                candidates.append("ship_sheep")
            if op.expected in {"i", "iː"} and heard == "ɪ":
                candidates.append("ship_sheep")

        if op.kind in {"del", "sub"} and op.expected == "h" and relative_pos(op) == 0:
            candidates.append("h_initial")

        if (
            op.kind in {"del", "sub"}
            and op.expected == "ɹ"
            and relative_pos(op) == len(expected) - 1
            and not phones_equal(op.heard or "", "ɹ")
        ):
            candidates.append("final_r")

    if len(lower_word) > 2 and lower_word.endswith("ed"):
        for op in word_ops:
            rel = relative_pos(op)
            if op.kind in {"sub", "del"} and rel >= len(expected) - 2:
                candidates.append("ed_ending")
                break
            if op.kind == "ins" and is_vowel(op.heard or "") and rel >= len(expected) - 1:
                candidates.append("ed_ending")
                break

    if not lower_word.endswith("ed"):
        for op in word_ops:
            if op.kind != "ins" or not is_vowel(op.heard or ""):
                continue
            rel = relative_pos(op)
            if rel >= len(expected) - 1:
                candidates.append("epenthetic_vowel")
                break
            if (
                rel >= len(expected) - 2
                and expected
                and is_consonant(expected[-1])
            ):
                candidates.append("epenthetic_vowel")
                break

    if not candidates:
        return None

    category = min(candidates, key=lambda item: CATEGORY_PRIORITY[item])
    tip = ed_ending_tip(expected) if category == "ed_ending" else ISSUE_TIPS[category]

    return {
        "category": category,
        "wordIndex": word.index,
        "word": word.word,
        "expectedIpa": " ".join(expected),
        "heardIpa": " ".join(heard_phones),
        "tip": tip,
        "severity": CATEGORY_SEVERITY[category],
        "score": score,
    }


def align_words(
    expected_words: List[ExpectedWord], heard_phones: List[str]
) -> AlignmentResult:
    active_words = [word for word in expected_words if word.phones]
    if not active_words:
        return AlignmentResult(words=[], overall_score=0, issues=[])

    flat_expected: List[str] = []
    word_of: List[int] = []
    start_positions: Dict[int, int] = {}
    for position, word in enumerate(active_words):
        start_positions[word.index] = len(flat_expected)
        for phone in word.phones:
            flat_expected.append(phone)
            word_of.append(position)

    ops = _align_sequences(flat_expected, heard_phones)

    for op in ops:
        if op.kind == "ins":
            op.word_index = _word_for_insertion(
                op.expected_pos, op.heard or "", active_words, word_of
            )
        else:
            op.word_index = active_words[word_of[op.expected_pos]].index

    words: List[WordScore] = []
    all_issues: List[Dict] = []
    weighted_total = 0.0
    weight_sum = 0

    for word in active_words:
        word_ops = [op for op in ops if op.word_index == word.index]
        distance = sum(1 for op in word_ops if op.kind != "match")
        score = round(100 * max(0.0, 1.0 - distance / max(1, len(word.phones))))

        heard_ordered = sorted(
            (op for op in word_ops if op.heard_pos is not None),
            key=lambda op: op.heard_pos or 0,
        )
        heard_phones = [op.heard for op in heard_ordered if op.heard]

        issue = _detect_issue(
            word,
            start_positions[word.index],
            word_ops,
            heard_phones,
            score,
        )
        issues = [issue] if issue else []

        words.append(
            WordScore(
                index=word.index,
                word=word.word,
                score=score,
                expected_phones=list(word.phones),
                heard_phones=heard_phones,
                issues=issues,
            )
        )
        all_issues.extend(issues)
        weighted_total += score * len(word.phones)
        weight_sum += len(word.phones)

    overall_score = round(weighted_total / weight_sum) if weight_sum else 0
    all_issues.sort(
        key=lambda issue: (
            CATEGORY_PRIORITY.get(issue["category"], 99),
            issue["score"],
        )
    )

    return AlignmentResult(
        words=words,
        overall_score=overall_score,
        issues=all_issues,
    )


def select_top_issues(issues: List[Dict], max_words: int = 2) -> List[Dict]:
    selected: List[Dict] = []
    seen = set()
    for issue in issues:
        word_index = issue.get("wordIndex")
        if word_index in seen:
            continue
        seen.add(word_index)
        selected.append(issue)
        if len(selected) >= max_words:
            break
    return selected
