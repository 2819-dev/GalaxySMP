"""The Hebrew calendar, so the Jewish holidays land on the right days every year (no table to keep up to date).

The arithmetic is the fixed Hebrew calendar (molad and postponement rules), as in Reingold & Dershowitz,
"Calendrical Calculations". Dates are Python dates; date.toordinal() is the same day count ("R.D.") the book uses.

    to_date(year, month, day)   a Hebrew date -> datetime.date. Months by name: Tishri, Heshvan, Kislev, Tevet,
                                Shevat, Adar I, Adar (Adar II in a leap year), Nisan, Iyar, Sivan, Tammuz, Av, Elul.
    from_date(d)                datetime.date -> (year, month name, day)
"""
import datetime

EPOCH = -1373427            # R.D. of 1 Tishri AM 1
MONTHS = ["Tishri", "Heshvan", "Kislev", "Tevet", "Shevat", "Adar I", "Adar", "Nisan", "Iyar", "Sivan", "Tammuz", "Av", "Elul"]


def leap(year):
    return (7 * year + 1) % 19 < 7


def _elapsed(year):
    months = (235 * year - 234) // 19
    parts = 12084 + 13753 * months
    day = months * 29 + parts // 25920
    return day + 1 if (3 * (day + 1)) % 7 < 3 else day


def _correction(year):
    ny0, ny1, ny2 = _elapsed(year - 1), _elapsed(year), _elapsed(year + 1)
    if ny2 - ny1 == 356:
        return 2
    if ny1 - ny0 == 382:
        return 1
    return 0


def new_year(year):
    """R.D. of 1 Tishri (Rosh Hashanah) of this Hebrew year."""
    return EPOCH + _elapsed(year) + _correction(year)


def year_days(year):
    return new_year(year + 1) - new_year(year)


def month_lengths(year):
    """[(month name, days)] from Tishri to Elul for this Hebrew year (Adar I only in leap years)."""
    n = year_days(year)
    out = []
    for m in MONTHS:
        if m == "Adar I" and not leap(year):
            continue
        days = {"Tishri": 30, "Heshvan": 30 if n % 10 == 5 else 29, "Kislev": 29 if n % 10 == 3 else 30, "Tevet": 29,
                "Shevat": 30, "Adar I": 30, "Adar": 29, "Nisan": 30, "Iyar": 29, "Sivan": 30, "Tammuz": 29, "Av": 30,
                "Elul": 29}[m]
        out.append((m, days))
    return out


def to_date(year, month, day):
    if month == "Adar II":
        month = "Adar"
    rd = new_year(year)
    for m, n in month_lengths(year):
        if m == month:
            return datetime.date.fromordinal(rd + day - 1)
        rd += n
    raise ValueError(f"no month {month} in {year}")


def from_date(d):
    rd = d.toordinal()
    year = d.year + 3760
    while new_year(year + 1) <= rd:
        year += 1
    while new_year(year) > rd:
        year -= 1
    start = new_year(year)
    for m, n in month_lengths(year):
        if rd < start + n:
            return year, ("Adar II" if m == "Adar" and leap(year) else m), rd - start + 1
        start += n
    raise ValueError(d)
