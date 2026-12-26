export function dedupeSongs(songs) {
  if (!Array.isArray(songs)) return [];
  const seen = new Set();
  const result = [];
  for (const song of songs) {
    if (!song || typeof song.videoId !== 'string' || seen.has(song.videoId)) continue;
    seen.add(song.videoId);
    result.push(song);
  }
  return result;
}

function shuffleArray(values, random = Math.random) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

export function createShuffleOrder(items, currentIndex, random = Math.random) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const currentId = currentIndex >= 0 ? items[currentIndex]?.videoId : null;
  const otherIds = items
    .map((item) => item.videoId)
    .filter((videoId) => videoId !== currentId);
  const shuffled = shuffleArray(otherIds, random);
  return currentId ? [currentId, ...shuffled] : shuffled;
}

export function getAdjacentIndex(state, direction, { fromEnded = false } = {}) {
  const { queue, currentIndex, shuffle, shuffleOrder, repeat } = state;
  if (!Array.isArray(queue) || queue.length === 0 || currentIndex < 0) return -1;

  // Repeat-one only loops on natural track end. Explicit Next/Previous still
  // moves through the queue (and wraps when repeat-all is active).
  if (fromEnded && repeat === 'one') return currentIndex;

  if (shuffle && Array.isArray(shuffleOrder) && shuffleOrder.length > 0) {
    const currentId = queue[currentIndex]?.videoId;
    const currentOrderIndex = shuffleOrder.indexOf(currentId);
    if (currentOrderIndex === -1) {
      const fallback = currentIndex + direction;
      if (fallback >= 0 && fallback < queue.length) return fallback;
      if (repeat === 'all') return direction > 0 ? 0 : queue.length - 1;
      return -1;
    }

    const nextOrderIndex = currentOrderIndex + direction;
    if (nextOrderIndex >= 0 && nextOrderIndex < shuffleOrder.length) {
      const nextId = shuffleOrder[nextOrderIndex];
      const queueIndex = queue.findIndex((item) => item.videoId === nextId);
      if (queueIndex !== -1) return queueIndex;
    }

    if (repeat === 'all') {
      const wrappedOrderIndex = nextOrderIndex < 0 ? shuffleOrder.length - 1 : 0;
      const wrappedId = shuffleOrder[wrappedOrderIndex];
      const queueIndex = queue.findIndex((item) => item.videoId === wrappedId);
      if (queueIndex !== -1) return queueIndex;
    }
    return -1;
  }

  const nextIndex = currentIndex + direction;
  if (nextIndex >= 0 && nextIndex < queue.length) return nextIndex;
  if (repeat === 'all') return nextIndex < 0 ? queue.length - 1 : 0;
  return -1;
}

export function getUpcomingEntries(state) {
  const { queue, currentIndex, shuffle, shuffleOrder, repeat } = state;
  if (!Array.isArray(queue) || queue.length === 0 || currentIndex < 0) return [];

  if (shuffle && Array.isArray(shuffleOrder) && shuffleOrder.length > 0) {
    const currentId = queue[currentIndex]?.videoId;
    const currentOrderIndex = shuffleOrder.indexOf(currentId);
    if (currentOrderIndex !== -1) {
      const afterCurrent = shuffleOrder.slice(currentOrderIndex + 1);
      const wrapped = repeat === 'all' ? shuffleOrder.slice(0, currentOrderIndex + 1) : [];
      return [...afterCurrent, ...wrapped]
        .map((videoId) => {
          const queueIndex = queue.findIndex((item) => item.videoId === videoId);
          return queueIndex >= 0 ? { song: queue[queueIndex], queueIndex } : null;
        })
        .filter(Boolean);
    }
  }

  const rest = queue.slice(currentIndex + 1).map((song, offset) => ({
    song,
    queueIndex: currentIndex + 1 + offset,
  }));
  if (repeat !== 'all') return rest;

  const wrapped = queue.slice(0, currentIndex + 1).map((song, offset) => ({
    song,
    queueIndex: offset,
  }));
  return [...rest, ...wrapped];
}
