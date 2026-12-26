import re
from datetime import date, datetime, time

from django.utils import timezone

# Порядок важен: "авиа" не должно перебивать более точные слова.
TRANSPORT_WORDS = (
    ("самолет", "plane"),
    ("авиа", "plane"),
    ("поезд", "train"),
    ("электрич", "train"),
    ("автобус", "bus"),
    ("маршрут", "bus"),
    ("автомобиль", "car"),
    ("такси", "car"),
)

DATE_RE = re.compile(r"\b(\d{1,2}[./]\d{1,2}[./]\d{2,4})\b")
TIME_RE = re.compile(r"\b(?:[01]?\d|2[0-3]):[0-5]\d\b")
ROUTE_RE = re.compile(
    r"(?:рейс|поезд|автобус|электричка|маршрутка)\s*[№#]?\s*"
    r"([A-Za-zА-Яа-яЁё]{0,3}\s?\d{1,5}[A-Za-zА-Яа-яЁё]?)",
    re.IGNORECASE,
)
SEAT_RE = re.compile(
    r"(?:место|seat)\s*[:№]?\s*([0-9]{1,4}[A-Za-zА-Яа-яЁё]?)",
    re.IGNORECASE,
)
ORIGIN_RE = re.compile(
    r"(?:пункт отправления|откуда|отправление|from)\s*[:\-]\s*(.+)",
    re.IGNORECASE,
)
DESTINATION_RE = re.compile(
    r"(?:пункт назначения|куда|прибытие|назначение|to)\s*[:\-]\s*(.+)",
    re.IGNORECASE,
)
ARROW_RE = re.compile(
    r"([A-Za-zА-Яа-яЁё .\-]{2,100})\s*(?:→|->|—>)\s*"
    r"([A-Za-zА-Яа-яЁё .\-]{2,100})"
)

REQUIRED_FIELDS = (
    "transport_type",
    "departure_at",
    "arrival_at",
    "origin_point",
    "destination_point",
    "route_number",
    "seat",
)


def _clean_point(value: str | None) -> str | None:
    if not value:
        return None

    value = value.strip(" .,;")
    if not value:
        return None

    # Не принимаем за город время или дату.
    if TIME_RE.fullmatch(value) or DATE_RE.fullmatch(value):
        return None

    return value[:200]


def _parse_date(value: str) -> date | None:
    try:
        day, month, year = (int(part) for part in re.split(r"[./]", value))
        if year < 100:
            year += 2000
        return date(year, month, day)
    except (TypeError, ValueError):
        return None


def _parse_time(value: str) -> time | None:
    try:
        return datetime.strptime(value, "%H:%M").time()
    except ValueError:
        return None


def _combine(day: date, at: time) -> str | None:
    try:
        return timezone.make_aware(datetime.combine(day, at)).isoformat()
    except (OverflowError, ValueError):
        return None


def _find_route(text: str) -> str | None:
    match = ROUTE_RE.search(text)
    if match is None:
        return None
    return " ".join(match.group(1).split())


def parse_ticket_text(text: str) -> dict:
    """Достаёт из текста билета поля, совместимые с TicketCreateSerializer.

    Возвращает только распознанные поля и список warnings. Функция намеренно
    консервативна: лучше не распознать поле, чем подставить неверное значение.
    """
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    flat = " ".join(lines)
    lower = flat.lower()

    result: dict = {}

    for word, kind in TRANSPORT_WORDS:
        if word in lower:
            result["transport_type"] = kind
            break

    route_number = _find_route(flat)
    if route_number:
        result["route_number"] = route_number

    if match := SEAT_RE.search(flat):
        result["seat"] = match.group(1)

    for line in lines:
        if "origin_point" not in result and (match := ORIGIN_RE.search(line)):
            if point := _clean_point(match.group(1)):
                result["origin_point"] = point

        if "destination_point" not in result and (
            match := DESTINATION_RE.search(line)
        ):
            if point := _clean_point(match.group(1)):
                result["destination_point"] = point

    if "origin_point" not in result or "destination_point" not in result:
        if match := ARROW_RE.search(flat):
            origin = _clean_point(match.group(1))
            destination = _clean_point(match.group(2))
            if origin and "origin_point" not in result:
                result["origin_point"] = origin
            if destination and "destination_point" not in result:
                result["destination_point"] = destination

    dates = [parsed for value in DATE_RE.findall(flat) if (parsed := _parse_date(value))]
    times = [parsed for value in TIME_RE.findall(flat) if (parsed := _parse_time(value))]

    if dates and times:
        departure_at = _combine(dates[0], times[0])
        if departure_at:
            result["departure_at"] = departure_at

        arrival_date = dates[1] if len(dates) > 1 else dates[0]
        arrival_time = times[1] if len(times) > 1 else None
        if arrival_time is not None:
            arrival_at = _combine(arrival_date, arrival_time)
            if arrival_at:
                result["arrival_at"] = arrival_at

    # В результате храним коды нераспознанных полей, а не готовый текст:
    # человекочитаемую подпись на нужном языке собирает API при отдаче
    # (см. ExtractResultView), т.к. задача OCR выполняется без HTTP-запроса.
    result["warnings"] = [field for field in REQUIRED_FIELDS if field not in result]
    return result
