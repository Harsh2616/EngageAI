import asyncio
from abc import ABC, abstractmethod
from collections import defaultdict
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class RealtimeEvent:
    """Typed topic event delivered over SSE."""

    event_type: str
    data: dict[str, Any]


class EventPublisher(ABC):
    """Pluggable pub/sub interface (in-memory locally, Redis-ready in cloud)."""

    @abstractmethod
    async def publish(self, topic: str, event_type: str, data: dict[str, Any]) -> None:
        """Broadcast an event to all subscribers on a topic."""

    @abstractmethod
    def subscribe(self, topic: str) -> AsyncIterator[RealtimeEvent]:
        """Yield events for a topic and clean up on disconnect."""

    @abstractmethod
    def subscriber_count(self, topic: str | None = None) -> int:
        """Return count of active subscribers for one or all topics."""


class InMemoryEventPublisher(EventPublisher):
    """In-memory asyncio.Queue topic pub/sub manager."""

    def __init__(self) -> None:
        self._topics: dict[str, set[asyncio.Queue[RealtimeEvent]]] = defaultdict(set)

    async def publish(self, topic: str, event_type: str, data: dict[str, Any]) -> None:
        event = RealtimeEvent(event_type=event_type, data=data)
        for queue in list(self._topics.get(topic, ())):
            await queue.put(event)

    @asynccontextmanager
    async def _subscription(self, topic: str) -> AsyncIterator[asyncio.Queue[RealtimeEvent]]:
        queue: asyncio.Queue[RealtimeEvent] = asyncio.Queue()
        self._topics[topic].add(queue)
        try:
            yield queue
        finally:
            subscribers = self._topics.get(topic)
            if subscribers is not None:
                subscribers.discard(queue)
                if not subscribers:
                    self._topics.pop(topic, None)

    async def subscribe(self, topic: str) -> AsyncIterator[RealtimeEvent]:
        async with self._subscription(topic) as queue:
            while True:
                yield await queue.get()

    def subscriber_count(self, topic: str | None = None) -> int:
        if topic is not None:
            return len(self._topics.get(topic, ()))
        return sum(len(queues) for queues in self._topics.values())


event_publisher = InMemoryEventPublisher()
