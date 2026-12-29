"""Fixture search that treats Bondi 288 and Bondi Beach_FBT_Mobo_288 as the same fixture."""
import re

from sqlalchemy import and_, func, or_

from .text_search import search_tokens


def _norm(column):
    return func.trim(func.regexp_replace(func.upper(func.coalesce(column, "")), r"[^A-Z0-9]+", " ", "g"))


def _word_prefix(column, token: str):
    return _norm(column).op("~*")(rf"(^| ){re.escape(token.upper())}")


def _number_token(column, number: int):
    return _norm(column).op("~*")(rf"(^| )0*{number}( |$)")


def fixture_search_filter(q: str | None, fixture_model, *extra_columns):
    tokens = search_tokens(q)
    if not tokens:
        return None

    fields = (
        fixture_model.fixture_name,
        fixture_model.asset_tag,
        fixture_model.fixture_serial_number,
        fixture_model.production_line,
        fixture_model.manufacturer,
        *extra_columns,
    )
    clauses = []
    for token in tokens:
        token_clauses = []
        if token.isdigit():
            number = int(token)
            token_clauses.append(fixture_model.fixture_name.op("~*")(rf"_0*{number}$"))
            token_clauses.append(_number_token(fixture_model.production_line, number))
            for column in extra_columns:
                token_clauses.append(_number_token(column, number))
            if len(token) >= 3:
                token_clauses.append(fixture_model.fixture_name.ilike(f"%{token}%"))
            if len(token) >= 4:
                token_clauses.append(_number_token(fixture_model.fixture_name, number))
                token_clauses.append(fixture_model.fixture_serial_number.ilike(f"%{token}%"))
                token_clauses.append(fixture_model.asset_tag.ilike(f"%{token}%"))
            else:
                token_clauses.append(_number_token(fixture_model.fixture_serial_number, number))
                token_clauses.append(_number_token(fixture_model.asset_tag, number))
        else:
            for column in fields:
                token_clauses.append(_word_prefix(column, token))
                if len(token) >= 3:
                    token_clauses.append(column.ilike(f"%{token}%"))
        clauses.append(or_(*token_clauses))
    return and_(*clauses)
