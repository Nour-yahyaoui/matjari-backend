#!/usr/bin/env python3
"""Consistent SQLite online backup, including committed WAL data. No dependencies."""
import argparse
import os
import pathlib
import sqlite3

def backup(source, target):
    source, target = pathlib.Path(source).resolve(), pathlib.Path(target).resolve()
    if not source.is_file():
        raise ValueError('Source database does not exist')
    if source == target or target.exists():
        raise ValueError('Choose a new backup file; existing files are never overwritten')
    target.parent.mkdir(parents=True, exist_ok=True)
    # Exclusive creation prevents accidentally overwriting an existing snapshot.
    fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    os.close(fd)
    try:
        with sqlite3.connect(source.as_uri() + '?mode=ro', uri=True) as src:
            with sqlite3.connect(target) as dst:
                src.backup(dst)
                if dst.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                    raise ValueError('Backup integrity check failed')
                if dst.execute('PRAGMA foreign_key_check').fetchone() is not None:
                    raise ValueError('Backup contains invalid foreign-key references')
    except Exception:
        target.unlink(missing_ok=True)
        raise
    return target

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source')
    parser.add_argument('target')
    args = parser.parse_args()
    print(backup(args.source, args.target))
