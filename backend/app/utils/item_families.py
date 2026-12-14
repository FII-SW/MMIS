"""Item families ("Black fan", "Power cable"...) group part numbers. Free text, so these helpers keep
spelling consistent and spot near-duplicates such as "fan black" / "Black fans"."""
import re
from collections import Counter, defaultdict

MAX_FAMILY_LEN = 100


def clean_family(value) -> str | None:
    """Trim, collapse inner whitespace, cap the length. Empty -> None."""
    text = re.sub(r"\s+", " ", str(value or "")).strip()
    return text[:MAX_FAMILY_LEN] or None


def family_key(value) -> str:
    """Case/whitespace-insensitive identity: 'Black  Fan' == 'black fan'."""
    return (clean_family(value) or "").lower()


def _stem(token: str) -> str:
    if len(token) > 3 and token.endswith("s") and not token.endswith("ss"):
        return token[:-1]
    return token


def similarity_key(value) -> str:
    """Word order, case, punctuation and simple plurals ignored: 'fan black' ~ 'Black fans' ~ 'black-fan'."""
    tokens = [_stem(t) for t in re.findall(r"[a-z0-9]+", (clean_family(value) or "").lower())]
    return " ".join(sorted(tokens))


def build_family_index(names_with_counts) -> dict[str, str]:
    """family_key -> the spelling used by most items. `names_with_counts` is [(name, item_count), ...]."""
    spellings: dict[str, Counter] = defaultdict(Counter)
    for name, count in names_with_counts:
        cleaned = clean_family(name)
        if cleaned:
            spellings[family_key(cleaned)][cleaned] += int(count or 0) or 1
    return {key: counter.most_common(1)[0][0] for key, counter in spellings.items()}


def canonical_family(index: dict[str, str], value) -> str | None:
    """Reuse the existing spelling when the same family is typed in a different case."""
    cleaned = clean_family(value)
    if cleaned is None:
        return None
    return index.get(family_key(cleaned), cleaned)


def similar_groups(names_with_counts) -> list[list[str]]:
    """Groups of 2+ different spellings that probably mean the same family."""
    groups: dict[str, set[str]] = defaultdict(set)
    for name, _count in names_with_counts:
        cleaned = clean_family(name)
        if cleaned:
            groups[similarity_key(cleaned)].add(cleaned)
    return [sorted(group, key=str.lower) for group in groups.values() if len(group) > 1]
