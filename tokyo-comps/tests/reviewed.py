"""The 24 annual reports a person has read next to our numbers (23 December 2026).

Tests that say "nothing odd here" or name an amount hold for these reports only.
A company added later, or next year's report, may well raise a flag. That is for
data/QUALITY.md to show, and no reason for every pull request to turn red."""
DOCS = {
    "3099": "S100YD7C", "3382": "S100Y4VB", "6501": "S100YGBO", "6503": "S100YD3V",
    "6702": "S100YM3K", "6752": "S100YETA", "6758": "S100YE2C", "7201": "S100YH2B",
    "7203": "S100Y8NY", "7261": "S100YDZ1", "7267": "S100YDD9", "7269": "S100YFG2",
    "7270": "S100YFKZ", "7532": "S100Z42G", "8001": "S100YA6H", "8002": "S100YAY4",
    "8031": "S100YAVT", "8053": "S100YARD", "8058": "S100YB25", "8267": "S100Y5VH",
    "9432": "S100YCP3", "9433": "S100YKG2", "9434": "S100YE76", "9983": "S100ZKET",
}


def reviewed(store) -> list[str]:
    return [code for code, entry in store.manifest.items() if DOCS.get(code) == entry["doc_id"]]
