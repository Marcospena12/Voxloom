import logging
import os
import sys
import threading
from typing import Dict, List, Tuple

logger = logging.getLogger("voxloom.espeak")

_lock = threading.RLock()
_phone_cache: Dict[Tuple[str, str], Tuple[str, ...]] = {}
_MAX_CACHE_ENTRIES = 4096


def setup_espeak_windows() -> bool:
    if sys.platform == "win32":
        try:
            import espeakng_loader
            from phonemizer.backend.espeak.wrapper import EspeakWrapper

            lib_path = str(espeakng_loader.get_library_path())
            data_path = str(espeakng_loader.get_data_path())
            if os.path.exists(lib_path):
                EspeakWrapper.set_library(lib_path)
            if os.path.exists(data_path):
                EspeakWrapper.set_data_path(data_path)
            return True
        except Exception as exc:
            logger.warning(f"Não foi possível inicializar espeakng_loader: {exc}")
            return False
    return True


setup_espeak_windows()


def _phonemize_batch(words: List[str], lang: str) -> List[str]:
    from phonemizer import phonemize
    from phonemizer.separator import Separator

    return phonemize(
        words,
        language=lang,
        backend="espeak",
        strip=True,
        with_stress=False,
        separator=Separator(word="|", phone=" "),
    )


def phonemize_words(words: List[str], lang: str = "en-us") -> List[List[str]]:
    normalized_lang = (lang or "en-us").lower()
    cleaned = [(word or "").strip() for word in words]
    results: List[List[str]] = [[] for _ in cleaned]

    with _lock:
        missing: List[str] = []
        positions: Dict[str, List[int]] = {}
        for index, word in enumerate(cleaned):
            if not word:
                continue
            key = (word.lower(), normalized_lang)
            cached = _phone_cache.get(key)
            if cached is not None:
                results[index] = list(cached)
            else:
                positions.setdefault(word, []).append(index)
                if word not in missing:
                    missing.append(word)

        if missing:
            try:
                phonemized = _phonemize_batch(missing, normalized_lang)
            except Exception as exc:
                logger.warning(f"Falha ao fonemizar em lote, tentando palavra a palavra: {exc}")
                phonemized = []
                for word in missing:
                    try:
                        phonemized.append(_phonemize_batch([word], normalized_lang)[0])
                    except Exception:
                        phonemized.append("")

            for word, text in zip(missing, phonemized):
                phones = tuple(token for token in (text or "").split() if token)
                key = (word.lower(), normalized_lang)
                _phone_cache[key] = phones
                for index in positions.get(word, []):
                    results[index] = list(phones)

        if len(_phone_cache) > _MAX_CACHE_ENTRIES:
            for key in list(_phone_cache.keys())[: _MAX_CACHE_ENTRIES // 4]:
                _phone_cache.pop(key, None)

    return results


def phonemize_word(word: str, lang: str = "en-us") -> List[str]:
    return phonemize_words([word], lang)[0]
