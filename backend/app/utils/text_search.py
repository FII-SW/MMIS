"""Split search text so spaced or punctuated queries still match."""
import re

from sqlalchemy import and_, or_


def search_tokens(q: str | None) -> list[str]:
    return [part for part in re.split(r"[^A-Za-z0-9]+", q or "") if part]


def columns_match_query(q: str | None, *columns):
    tokens = search_tokens(q)
    if not tokens or not columns:
        return None
    clauses = []
    for token in tokens:
        like = f"%{token}%"
        clauses.append(or_(*[column.ilike(like) for column in columns]))
    return and_(*clauses)
