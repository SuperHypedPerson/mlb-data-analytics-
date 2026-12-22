"""Alias: the importer lives in data_pipeline/fetchers/amateur_csv_loader.py."""
from ..fetchers.amateur_csv_loader import *  # noqa: F401,F403
from ..fetchers.amateur_csv_loader import main

if __name__ == "__main__":
    raise SystemExit(main())
