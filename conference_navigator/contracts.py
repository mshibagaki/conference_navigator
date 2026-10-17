"""Dependency-free checker for the keywords used by the bundled JSON contracts.

This is not a general-purpose JSON Schema implementation. Unknown validation
keywords fail closed, so a schema change cannot silently weaken a contract.
"""
from datetime import date, datetime
import json
from pathlib import Path
import re

META = {'$schema', 'title', 'description'}
SUPPORTED = META | {'type', 'required', 'properties', 'additionalProperties', 'items', 'const', 'enum', 'not', 'anyOf', 'oneOf', 'minimum', 'maximum', 'minLength', 'minItems', 'uniqueItems', 'pattern', 'format'}


def check(schema, value, path='$'):
    if set(schema) - SUPPORTED:
        raise ValueError('Unsupported contract keyword: ' + ', '.join(sorted(set(schema) - SUPPORTED)))
    errors = []
    types = {'object': lambda v: isinstance(v, dict), 'array': lambda v: isinstance(v, list), 'string': lambda v: isinstance(v, str), 'boolean': lambda v: type(v) is bool, 'integer': lambda v: type(v) is int, 'number': lambda v: type(v) in (int, float)}
    expected = schema.get('type')
    if expected and not any(types[t](value) for t in ([expected] if isinstance(expected, str) else expected)):
        return [path + ': wrong type']
    if 'const' in schema and (value != schema['const'] or isinstance(value, bool) != isinstance(schema['const'], bool)):
        errors.append(path + ': unexpected constant')
    if 'enum' in schema and value not in schema['enum']:
        errors.append(path + ': unexpected enum value')
    if 'not' in schema and not check(schema['not'], value, path):
        errors.append(path + ': prohibited field/content')
    for key in ('anyOf', 'oneOf'):
        if key in schema:
            matches = sum(not check(s, value, path) for s in schema[key])
            if (key == 'anyOf' and matches == 0) or (key == 'oneOf' and matches != 1):
                errors.append(path + ': does not match ' + key)
    if isinstance(value, dict):
        for key in schema.get('required', []):
            if key not in value:
                errors.append(path + ': missing ' + key)
        properties = schema.get('properties', {})
        for key, child in value.items():
            if key in properties:
                errors += check(properties[key], child, path + '.' + key)
            elif schema.get('additionalProperties') is False:
                errors.append(path + ': unsupported property ' + key)
            elif isinstance(schema.get('additionalProperties'), dict):
                errors += check(schema['additionalProperties'], child, path + '.' + key)
    if isinstance(value, list):
        if len(value) < schema.get('minItems', 0):
            errors.append(path + ': too few items')
        if schema.get('uniqueItems') and len({json.dumps(x, sort_keys=True) for x in value}) != len(value):
            errors.append(path + ': duplicate item')
        if 'items' in schema:
            for i, child in enumerate(value):
                errors += check(schema['items'], child, path + '[' + str(i) + ']')
    if isinstance(value, str):
        if len(value) < schema.get('minLength', 0):
            errors.append(path + ': string is too short')
        if 'pattern' in schema and not re.search(schema['pattern'], value):
            errors.append(path + ': pattern mismatch')
        try:
            if schema.get('format') == 'date' and date.fromisoformat(value).isoformat() != value:
                raise ValueError()
            if schema.get('format') == 'date-time':
                parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
                if parsed.tzinfo is None:
                    raise ValueError()
        except (ValueError, TypeError):
            errors.append(path + ': invalid date/date-time')
    if type(value) in (int, float):
        if value < schema.get('minimum', float('-inf')) or value > schema.get('maximum', float('inf')):
            errors.append(path + ': outside numeric range')
    return errors


def contract(name, value):
    schema = json.loads((Path(__file__).resolve().parent.parent / 'schemas' / (name + '.schema.json')).read_text(encoding='utf-8'))
    return check(schema, value)
