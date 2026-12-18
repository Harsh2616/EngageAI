from collections import deque
from collections.abc import Sequence
import heapq


def moving_average(values: Sequence[float], window_size: int = 3) -> list[float]:
    """Compute sliding-window averages in O(n) time."""
    if window_size <= 0:
        raise ValueError("window_size must be a positive integer.")
    n = len(values)
    if n == 0:
        return []

    eff_window = min(window_size, n)
    averages: list[float] = []
    running_sum = 0.0
    for idx, val in enumerate(values):
        running_sum += float(val)
        if idx >= eff_window:
            running_sum -= float(values[idx - eff_window])
        denom = eff_window if idx >= eff_window - 1 else idx + 1
        averages.append(round(running_sum / denom, 4))
    return averages


def longest_sustained(values: Sequence[float], threshold: float = 0.7) -> int:
    """Return the longest contiguous run of windows meeting or exceeding threshold."""
    best = 0
    current = 0
    for val in values:
        if float(val) >= threshold:
            current += 1
            if current > best:
                best = current
        else:
            current = 0
    return best


def k_least_engaged(records: Sequence[tuple[str, float]], k: int) -> list[tuple[str, float]]:
    """Return the k lowest-scoring items ordered from lowest to highest score."""
    if k <= 0 or not records:
        return []
    return heapq.nsmallest(k, ((str(key), float(score)) for key, score in records), key=lambda item: item[1])


def max_drop(values: Sequence[float]) -> float:
    """Return the maximum peak-to-trough drop across ordered windows in O(n) time."""
    if len(values) < 2:
        return 0.0
    peak = float(values[0])
    worst_drop = 0.0
    for val in values[1:]:
        num = float(val)
        if num > peak:
            peak = num
        else:
            drop = peak - num
            if drop > worst_drop:
                worst_drop = drop
    return round(worst_drop, 4)


def window_max(values: Sequence[float], window_size: int = 3) -> list[float]:
    """Compute sliding-window maxima in O(n) using a monotonic deque."""
    if window_size <= 0:
        raise ValueError("window_size must be a positive integer.")
    if not values:
        return []

    eff_window = min(window_size, len(values))
    dq: deque[int] = deque()
    result: list[float] = []
    for idx, raw_val in enumerate(values):
        val = float(raw_val)
        while dq and dq[0] <= idx - eff_window:
            dq.popleft()
        while dq and float(values[dq[-1]]) <= val:
            dq.pop()
        dq.append(idx)
        result.append(round(float(values[dq[0]]), 4))
    return result


def merge_intervals(
    intervals: Sequence[tuple[int, int]],
    *,
    allow_adjacent: bool = True,
) -> list[tuple[int, int]]:
    """Merge overlapping (and optionally adjacent) [start, end] lost-moment intervals."""
    if not intervals:
        return []
    normalized = sorted((min(int(start), int(end)), max(int(start), int(end))) for start, end in intervals)
    gap = 1 if allow_adjacent else 0
    merged: list[tuple[int, int]] = [normalized[0]]
    for start, end in normalized[1:]:
        prev_start, prev_end = merged[-1]
        if start <= prev_end + gap:
            merged[-1] = (prev_start, max(prev_end, end))
        else:
            merged.append((start, end))
    return merged
