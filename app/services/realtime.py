import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any, Protocol


@dataclass(frozen=True)
class RealtimeEvent:
    """Typed topic payload published over SSE streams."""

    event_type: str
    data: dict[str, Any]


class EventPublisher(Protocol):
    """Interface for live lecture topic pub/sub (swappable with Redis)."""

    async def publish(self, topic: str, event_type: str, data: dict[str, Any]) -> None: ...

    def subscribe(self, topic: str) -> AsyncIterator[RealtimeEvent]: ...

    def subscriber_count(self) -> int: ...


class InMemoryEventPublisher:
    """Bounded asyncio.Queue pub/sub manager with slow-client eviction."""

    def __init__(self, max_queue_size: int = 64) -> None:
        self._topics: dict[str, set[asyncio.Queue[RealtimeEvent]]] = {}
        self._max_queue_size = max_queue_size

    async def publish(self, topic: str, event_type: str, data: dict[str, Any]) -> None:
        event = RealtimeEvent(event_type=event_type, data=data)
        subscribers = self._topics.get(topic)
        if not subscribers:
            return
        for queue in list(subscribers):
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                # Evict stalled subscriber queue so slow clients cannot exhaust memory
                subscribers.discard(queue)
        if not subscribers:
            self._topics.pop(topic, None)

    @asynccontextmanager
    async def _subscription(self, topic: str) -> AsyncIterator[asyncio.Queue[RealtimeEvent]]:
        queue: asyncio.Queue[RealtimeEvent] = asyncio.Queue(maxsize=self._max_queue_size)
        self._topics.setdefault(topic, set()).add(queue)
        try:
            yield queue
        finally:
            subs = self._topics.get(topic)
            if subs is not None:
                subs.discard(queue)
                if not subs:
                    self._topics.pop(topic, None)

    async def subscribe(self, topic: str) -> AsyncIterator[RealtimeEvent]:
        async with self._subscription(topic) as queue:
            while True:
                event = await queue.get()
                yield event

    def subscriber_count(self) -> int:
        return sum(len(queues) for queues in self._topics.values())


event_publisher = InMemoryEventPublisher()
