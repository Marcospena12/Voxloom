import unicodedata
from typing import Dict, Iterable, List, Tuple

VOWEL_CHARS = set("aeiouɑɛɜɪɔʊʌæəɐɚɝᵻɨøœyɵʉɯɒ")

TOKEN_REWRITES: Dict[str, Tuple[str, ...]] = {
    "eɪ": ("e", "ɪ"),
    "aɪ": ("a", "ɪ"),
    "aʊ": ("a", "ʊ"),
    "ɔɪ": ("ɔ", "ɪ"),
    "oʊ": ("o", "ʊ"),
    "əʊ": ("ə", "ʊ"),
    "ɪə": ("ɪ", "ə"),
    "eə": ("e", "ə"),
    "ʊə": ("ʊ", "ə"),
    "iə": ("i", "ə"),
    "uə": ("u", "ə"),
    "tʃ": ("t", "ʃ"),
    "dʒ": ("d", "ʒ"),
    "ts": ("t", "s"),
    "dz": ("d", "z"),
    "tɕ": ("t", "ɕ"),
    "dʑ": ("d", "ʑ"),
    "ɑːɹ": ("ɑː", "ɹ"),
    "ɔːɹ": ("ɔː", "ɹ"),
    "oːɹ": ("oː", "ɹ"),
    "ɜːɹ": ("ɜː", "ɹ"),
    "ɑɹ": ("ɑ", "ɹ"),
    "ɔɹ": ("ɔ", "ɹ"),
    "əɹ": ("ə", "ɹ"),
    "ər": ("ə", "ɹ"),
    "ɪɹ": ("ɪ", "ɹ"),
    "ɛɹ": ("ɛ", "ɹ"),
    "ʊɹ": ("ʊ", "ɹ"),
    "ɚ": ("ə", "ɹ"),
    "ɝ": ("ɜː", "ɹ"),
    "aɪɚ": ("a", "ɪ", "ə", "ɹ"),
    "aɪə": ("a", "ɪ", "ə"),
    "əl": ("ə", "l"),
    "n̩": ("ə", "n"),
    "l̩": ("ə", "l"),
    "r̩": ("ə", "ɹ"),
    "ai": ("a", "ɪ"),
    "au": ("a", "ʊ"),
    "ei": ("e", "ɪ"),
    "ou": ("o", "ʊ"),
    "ee": ("iː",),
    "oo": ("uː",),
    "th": ("θ",),
    "kh": ("k",),
    "ph": ("f",),
    "tsh": ("tʃ",),
    "tS": ("t", "ʃ"),
    "dZ": ("d", "ʒ"),
    "S": ("ʃ",),
    "Z": ("ʒ",),
    "N": ("ŋ",),
    "iːː": ("iː",),
}

SINGLE_REWRITES: Dict[str, str] = {
    "ɡ": "g",
    "r": "ɹ",
    "ɻ": "ɹ",
    "ɾ": "t",
    "ʔ": "t",
    "ɦ": "h",
    "ɫ": "l",
    "ɬ": "l",
    "ɐ": "ə",
    "ᵻ": "ɪ",
    "ɨ": "ɪ",
    "ɘ": "ə",
    "ɵ": "ə",
    "ʉ": "u",
    "ɯ": "u",
    "ä": "a",
    "c": "k",
    "ɟ": "g",
    "q": "k",
    "ʋ": "v",
    "ɸ": "f",
    "ɽ": "ɹ",
    "ʀ": "ʁ",
    "ɕ": "ʃ",
    "ʑ": "ʒ",
    "ʝ": "j",
    "β": "b",
    "ɣ": "g",
    "xʲ": "x",
    "tʰ": "t",
    "kʰ": "k",
    "dʰ": "d",
    "pʰ": "p",
    "bʰ": "b",
    "ɡʰ": "g",
    "s̪": "s",
    "t̪": "t",
    "nʲ": "n",
    "tʲ": "t",
    "dʲ": "d",
}

ACKNOWLEDGED_VOWELS = {
    "a",
    "aː",
    "e",
    "eː",
    "i",
    "iː",
    "o",
    "oː",
    "u",
    "uː",
    "ɑ",
    "ɑː",
    "ɛ",
    "ɛː",
    "ɜ",
    "ɜː",
    "ɪ",
    "ɪː",
    "ɔ",
    "ɔː",
    "ʊ",
    "ʊː",
    "ʌ",
    "æ",
    "ə",
    "ø",
    "øː",
    "œ",
    "œː",
    "y",
    "yː",
    "ɒ",
}

ACKNOWLEDGED_CONSONANTS = set(
    "pbtdkgfvθðszʃʒhtʃdʒmnŋlrɹjwɬxʁ"
)

SPECIAL_TOKENS = {"<pad>", "<s>", "</s>", "<unk>", "[PAD]", "|", ""}

ISSUE_TIPS = {
    "th_voiceless": "Língua entre os dentes e sopro: /θ/ em “think”, sem virar /t/ ou /s/.",
    "th_voiced": "Língua entre os dentes com voz: /ð/ em “this”, sem virar /d/ ou /v/.",
    "epenthetic_vowel": "Não acrescente uma vogal no fim: termine em consoante, sem o “-i” extra.",
    "ed_ending": "O -ed de “worked” soa /t/; não acrescente uma sílaba.",
    "ship_sheep": "“ship” tem /ɪ/ curto; “sheep” tem /iː/ longo.",
    "h_initial": "Aspire o h inicial de “house”, como um sopro antes da vogal.",
    "final_r": "O r final é /ɹ/, com a língua sem tocar o céu da boca.",
}

CATEGORY_PRIORITY = {
    "th_voiceless": 0,
    "th_voiced": 1,
    "epenthetic_vowel": 2,
    "ed_ending": 3,
    "ship_sheep": 4,
    "h_initial": 5,
    "final_r": 6,
}

CATEGORY_SEVERITY = {
    "th_voiceless": "high",
    "th_voiced": "high",
    "epenthetic_vowel": "medium",
    "ed_ending": "medium",
    "ship_sheep": "high",
    "h_initial": "medium",
    "final_r": "medium",
}

EQUIVALENT_PAIRS = {
    ("ɜ", "ə"),
    ("ɜː", "ə"),
}


def _strip_marks(token: str) -> str:
    decomposed = unicodedata.normalize("NFD", token)
    return "".join(char for char in decomposed if unicodedata.category(char) != "Mn")


def _clean_token(token: str) -> str:
    token = token.strip()
    for char in ("ˈ", "ˌ", "ːː"):
        token = token.replace(char, "" if char != "ːː" else "ː")
    token = token.replace("^", "")
    token = "".join(char for char in token if char not in ".,;:!?[](){}<>\"'`")
    return token


def _rewrite_token(token: str, depth: int = 0) -> List[str]:
    if depth > 4:
        return [token]
    if token in SPECIAL_TOKENS:
        return []
    if token in TOKEN_REWRITES:
        result: List[str] = []
        for part in TOKEN_REWRITES[token]:
            result.extend(_rewrite_token(part, depth + 1))
        return result
    if token in SINGLE_REWRITES:
        return _rewrite_token(SINGLE_REWRITES[token], depth + 1)
    if token in ACKNOWLEDGED_VOWELS or token in ACKNOWLEDGED_CONSONANTS:
        return [token]
    if len(token) == 1:
        return [token]
    return [token]


def canonicalize_phone(token: str) -> List[str]:
    cleaned = _clean_token(token)
    if not cleaned:
        return []
    cleaned = _strip_marks(cleaned)
    if not cleaned:
        return []
    parts = _rewrite_token(cleaned)
    result: List[str] = []
    for part in parts:
        if not part:
            continue
        if part in ACKNOWLEDGED_VOWELS or part in ACKNOWLEDGED_CONSONANTS or len(part) == 1:
            result.append(part)
        else:
            for char in part:
                result.extend(_rewrite_token(char))
    return result


def canonicalize_phones(tokens: Iterable[str]) -> List[str]:
    result: List[str] = []
    for token in tokens:
        result.extend(canonicalize_phone(token))
    return result


def phones_equal(left: str, right: str) -> bool:
    if left == right:
        return True
    return (left, right) in EQUIVALENT_PAIRS or (right, left) in EQUIVALENT_PAIRS


def is_vowel(phone: str) -> bool:
    if not phone:
        return False
    base = phone[0]
    return base in VOWEL_CHARS


def is_consonant(phone: str) -> bool:
    return bool(phone) and not is_vowel(phone)


def ed_ending_tip(phones: List[str]) -> str:
    if not phones:
        return ISSUE_TIPS["ed_ending"]
    last = phones[-1]
    if last == "t":
        return "O -ed depois de som sem voz soa /t/: “worked” → /wɜːkt/."
    if last == "d":
        if (
            len(phones) >= 3
            and phones[-2] in {"ɪ", "ə"}
            and phones[-3] in {"t", "d"}
        ):
            return "O -ed depois de /t/ ou /d/ soa /ɪd/: “needed” → /ˈniːdɪd/."
        return "O -ed depois de som com voz soa /d/: “played” → /pleɪd/."
    return ISSUE_TIPS["ed_ending"]
