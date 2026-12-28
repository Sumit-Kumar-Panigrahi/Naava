import { useCallback, useEffect, useRef, useState } from 'react';
import { isValidVideoId } from '../lib/format.js';
import {
  createShuffleOrder,
  dedupeSongs,
  getAdjacentIndex,
  getUpcomingEntries,
} from '../lib/queue.js';
import { loadYouTubeIframeApi } from '../lib/youtubeIframe.js';
import { createMediaSessionController } from '../lib/mediaSession.js';

const YT_STATE = {
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
};

const PLAYER_ERROR_MESSAGES = {
  2: 'This video has an invalid playback request.',
  5: 'This video cannot be played in the embedded player.',
  100: 'This video is unavailable or has been removed.',
  101: 'This video cannot be embedded. Try another track.',
  150: 'This video cannot be embedded. Try another track.',
};

function readStoredVolume() {
  try {
    const stored = window.localStorage.getItem('rhythmflow_volume');
    const parsed = Number.parseInt(stored ?? '', 10);
    if (Number.isFinite(parsed)) return Math.min(100, Math.max(0, parsed));
  } catch {
    // localStorage may be unavailable in restricted browsing contexts.
  }
  return 100;
}

function storeVolume(value) {
  try {
    window.localStorage.setItem('rhythmflow_volume', String(value));
  } catch {
    // Volume still works in memory if persistence is unavailable.
  }
}

export function useMusicPlayer({ onPlaybackStarted, canStartTrack } = {}) {
  const [queue, setQueue] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [shuffle, setShuffle] = useState(false);
  const [shuffleOrder, setShuffleOrder] = useState([]);
  const [repeat, setRepeat] = useState('off');

  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(readStoredVolume);
  const [muted, setMuted] = useState(false);
  const [playbackError, setPlaybackError] = useState('');

  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const playerReadyRef = useRef(false);
  const initializingRef = useRef(false);
  const mountedRef = useRef(false);
  const loadedVideoIdRef = useRef(null);
  const pendingVideoIdRef = useRef(null);
  const handleStateChangeRef = useRef(null);
  const handlePlayerErrorRef = useRef(null);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const currentSongRef = useRef(null);
  const onPlaybackStartedRef = useRef(onPlaybackStarted);
  const canStartTrackRef = useRef(canStartTrack);
  const mediaControllerRef = useRef(null);
  const mediaActionsRef = useRef({});
  const currentTimeRef = useRef(0);
  const playbackStateRef = useRef({
    queue: [],
    currentIndex: -1,
    shuffle: false,
    shuffleOrder: [],
    repeat: 'off',
  });

  const currentSong = currentIndex >= 0 ? queue[currentIndex] ?? null : null;

  useEffect(() => {
    playbackStateRef.current = { queue, currentIndex, shuffle, shuffleOrder, repeat };
    currentSongRef.current = currentSong;
    volumeRef.current = volume;
    mutedRef.current = muted;
    onPlaybackStartedRef.current = onPlaybackStarted;
    canStartTrackRef.current = canStartTrack;
  }, [queue, currentIndex, shuffle, shuffleOrder, repeat, currentSong, volume, muted, onPlaybackStarted, canStartTrack]);

  const initializePlayer = useCallback((initialVideoId) => {
    if (initializingRef.current || playerRef.current || !hostRef.current) return;
    if (!mountedRef.current || !isValidVideoId(initialVideoId)) return;

    initializingRef.current = true;
    setIsLoading(true);
    setPlaybackError('');

    loadYouTubeIframeApi()
      .then((YT) => {
        if (!mountedRef.current || !hostRef.current) {
          initializingRef.current = false;
          return;
        }

        const mountNode = document.createElement('div');
        mountNode.className = 'h-full w-full';
        hostRef.current.appendChild(mountNode);

        const pendingId = pendingVideoIdRef.current;
        const startVideoId = isValidVideoId(pendingId) ? pendingId : initialVideoId;

        let player;
        try {
          player = new YT.Player(mountNode, {
            width: '100%',
            height: '100%',
            videoId: startVideoId,
            playerVars: {
              autoplay: 1,
              controls: 1,
              enablejsapi: 1,
              playsinline: 1,
              rel: 0,
              origin: window.location.origin,
            },
            events: {
              onReady: (event) => {
                if (!mountedRef.current) return;
                initializingRef.current = false;
                playerRef.current = event.target;
                playerReadyRef.current = true;
                loadedVideoIdRef.current = startVideoId;
                setIsReady(true);

                try {
                  event.target.setVolume(volumeRef.current);
                  if (mutedRef.current) event.target.mute();
                } catch {
                  // Volume settings are applied again when playback starts.
                }

                const pending = pendingVideoIdRef.current;
                if (isValidVideoId(pending) && pending !== startVideoId) {
                  loadedVideoIdRef.current = pending;
                  setIsLoading(true);
                  setCurrentTime(0);
                  setDuration(0);
                  try {
                    event.target.loadVideoById(pending);
                  } catch {
                    setIsLoading(false);
                    setIsPlaying(false);
                    setPlaybackError('Playback could not be started. Please try again.');
                  }
                } else {
                  try {
                    event.target.playVideo();
                  } catch {
                    setIsLoading(false);
                    setPlaybackError('Playback could not be started. Please try again.');
                  }
                }
              },
              onStateChange: (event) => {
                if (typeof handleStateChangeRef.current === 'function') {
                  handleStateChangeRef.current(event.data);
                }
              },
              onError: (event) => {
                if (typeof handlePlayerErrorRef.current === 'function') {
                  handlePlayerErrorRef.current(event.data);
                }
              },
            },
          });
        } catch (error) {
          mountNode.remove();
          throw error;
        }

        playerRef.current = player;
      })
      .catch(() => {
        initializingRef.current = false;
        if (!mountedRef.current) return;
        setIsLoading(false);
        setIsPlaying(false);
        setPlaybackError('The YouTube player could not be loaded. Check your connection and try again.');
      });
  }, []);

  const startVideo = useCallback((videoId) => {
    pendingVideoIdRef.current = videoId;

    if (!isValidVideoId(videoId)) {
      setIsLoading(false);
      setIsPlaying(false);
      setPlaybackError('This track has an invalid video ID.');
      return;
    }

    setPlaybackError('');

    const player = playerRef.current;
    if (!player || !playerReadyRef.current) {
      initializePlayer(videoId);
      return;
    }

    if (loadedVideoIdRef.current === videoId) {
      try {
        const knownDuration = player.getDuration?.() || 0;
        const knownTime = player.getCurrentTime?.() || 0;
        if (knownDuration > 0 && knownTime >= knownDuration - 0.75) {
          player.seekTo(0, true);
          setCurrentTime(0);
        }
        player.playVideo();
      } catch {
        setIsLoading(false);
        setIsPlaying(false);
        setPlaybackError('Playback could not be started. Please try again.');
      }
      return;
    }

    loadedVideoIdRef.current = videoId;
    setIsLoading(true);
    setCurrentTime(0);
    setDuration(0);

    try {
      player.loadVideoById(videoId);
    } catch {
      setIsLoading(false);
      setIsPlaying(false);
      setPlaybackError('Playback could not be started. Please try again.');
    }
  }, [initializePlayer]);

  const replayCurrent = useCallback(() => {
    const player = playerRef.current;
    if (!player || !playerReadyRef.current) return;
    try {
      player.seekTo(0, true);
      player.playVideo();
      setCurrentTime(0);
    } catch {
      setPlaybackError('Playback could not be restarted. Please try again.');
    }
  }, []);

  const stopPlayback = useCallback(() => {
    pendingVideoIdRef.current = null;
    loadedVideoIdRef.current = null;
    const player = playerRef.current;
    if (player && playerReadyRef.current) {
      try {
        player.stopVideo();
      } catch {
        // Ignore player teardown failures.
      }
    }
    setIsPlaying(false);
    setIsLoading(false);
    setCurrentTime(0);
    setDuration(0);
    setPlaybackError('');
  }, []);

  const handleStateChange = useCallback((state) => {
    if (state === YT_STATE.PLAYING) {
      setIsPlaying(true);
      setIsLoading(false);
      const song = currentSongRef.current;
      if (song?.videoId && typeof onPlaybackStartedRef.current === 'function') {
        onPlaybackStartedRef.current(song);
      }
      return;
    }
    if (state === YT_STATE.PAUSED) {
      setIsPlaying(false);
      setIsLoading(false);
      return;
    }
    if (state === YT_STATE.BUFFERING) {
      setIsLoading(true);
      return;
    }
    if (state === YT_STATE.CUED) {
      setIsPlaying(false);
      setIsLoading(false);
      return;
    }
    if (state !== YT_STATE.ENDED) return;

    setIsPlaying(false);
    setIsLoading(false);

    const snapshot = playbackStateRef.current;
    if (!snapshot.queue.length || snapshot.currentIndex < 0) return;

    if (snapshot.repeat === 'one') {
      replayCurrent();
      return;
    }

    const nextIndex = getAdjacentIndex(snapshot, 1, { fromEnded: true });
    if (nextIndex < 0) return;
    if (nextIndex === snapshot.currentIndex) {
      replayCurrent();
      return;
    }

    const nextSong = snapshot.queue[nextIndex];
    if (!nextSong) return;
    if (typeof canStartTrackRef.current === 'function' && !canStartTrackRef.current(nextSong)) {
      return;
    }
    setCurrentIndex(nextIndex);
    startVideo(nextSong.videoId);
  }, [replayCurrent, startVideo]);

  const handlePlayerError = useCallback((code) => {
    setIsLoading(false);
    setIsPlaying(false);
    setPlaybackError(PLAYER_ERROR_MESSAGES[code] || 'This track could not be played. Please try another song.');
  }, []);

  useEffect(() => {
    handleStateChangeRef.current = handleStateChange;
    handlePlayerErrorRef.current = handlePlayerError;
  }, [handleStateChange, handlePlayerError]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const player = playerRef.current;
      playerRef.current = null;
      playerReadyRef.current = false;
      if (player && typeof player.destroy === 'function') {
        try {
          player.destroy();
        } catch {
          // Ignore player teardown failures.
        }
      }
    };
  }, []);

  useEffect(() => {
    const intervalId = setInterval(() => {
      const player = playerRef.current;
      if (!player || !playerReadyRef.current) return;
      try {
        const nextTime = player.getCurrentTime?.();
        const nextDuration = player.getDuration?.();
        if (Number.isFinite(nextTime)) {
          setCurrentTime((previous) => (Math.abs(previous - nextTime) > 0.05 ? nextTime : previous));
        }
        if (Number.isFinite(nextDuration) && nextDuration >= 0) {
          setDuration((previous) => (Math.abs(previous - nextDuration) > 0.05 ? nextDuration : previous));
        }
      } catch {
        // The player may briefly be unavailable during iframe transitions.
      }
    }, 500);

    return () => clearInterval(intervalId);
  }, []);

  const playFromPlaylist = (song, playlist) => {
    if (!song?.videoId) return;
    const source = Array.isArray(playlist) ? playlist : [];
    const nextQueue = dedupeSongs([...source, song]);
    let nextIndex = nextQueue.findIndex((item) => item.videoId === song.videoId);
    if (nextIndex === -1) {
      nextQueue.unshift(song);
      nextIndex = 0;
    }

    setQueue(nextQueue);
    setCurrentIndex(nextIndex);
    setShuffleOrder(shuffle ? createShuffleOrder(nextQueue, nextIndex) : []);
    startVideo(song.videoId);
  };

  const playCollection = (songs) => {
    const nextQueue = dedupeSongs(Array.isArray(songs) ? songs : []);
    if (!nextQueue.length) return;
    setQueue(nextQueue);
    setCurrentIndex(0);
    setShuffle(false);
    setShuffleOrder([]);
    startVideo(nextQueue[0].videoId);
  };

  const playShuffled = (songs) => {
    const nextQueue = dedupeSongs(Array.isArray(songs) ? songs : []);
    if (!nextQueue.length) return;
    const order = createShuffleOrder(nextQueue, -1);
    const firstIndex = Math.max(0, nextQueue.findIndex((item) => item.videoId === order[0]));
    setQueue(nextQueue);
    setCurrentIndex(firstIndex);
    setShuffle(true);
    setShuffleOrder(order);
    startVideo(nextQueue[firstIndex].videoId);
  };

  const playAtIndex = (index) => {
    if (index < 0 || index >= queue.length) return;
    const song = queue[index];
    if (!song) return;
    if (typeof canStartTrackRef.current === 'function' && !canStartTrackRef.current(song)) {
      return;
    }

    if (index !== currentIndex) setCurrentIndex(index);
    if (shuffle && !shuffleOrder.includes(song.videoId)) {
      setShuffleOrder((previous) => [...previous, song.videoId]);
    }
    startVideo(song.videoId);
  };

  const play = useCallback(() => {
    const song = currentSongRef.current;
    if (!song?.videoId) return;

    const player = playerRef.current;
    if (!player || !playerReadyRef.current) {
      startVideo(song.videoId);
      return;
    }

    try {
      const knownDuration = player.getDuration?.() || 0;
      const knownTime = player.getCurrentTime?.() || 0;
      if (knownDuration > 0 && knownTime >= knownDuration - 0.75) {
        player.seekTo(0, true);
        setCurrentTime(0);
      }
      player.playVideo();
    } catch {
      setPlaybackError('Playback could not be started. Please try again.');
    }
  }, [startVideo]);

  const pause = useCallback(() => {
    const player = playerRef.current;
    if (!player || !playerReadyRef.current) return;
    try {
      player.pauseVideo();
    } catch {
      // Ignore pause errors while the player is transitioning.
    }
  }, []);

  const togglePlay = () => {
    if (!currentSongRef.current) return;
    if (isPlaying) {
      pause();
      return;
    }
    play();
  };

  const goToSibling = useCallback((direction) => {
    if (!queue.length || currentIndex < 0) return;
    const snapshot = { queue, currentIndex, shuffle, shuffleOrder, repeat };
    const targetIndex = getAdjacentIndex(snapshot, direction);

    if (targetIndex < 0) {
      if (direction < 0) replayCurrent();
      return;
    }
    if (targetIndex === currentIndex) {
      startVideo(queue[targetIndex].videoId);
      return;
    }
    const targetSong = queue[targetIndex];
    if (!targetSong) return;
    if (typeof canStartTrackRef.current === 'function' && !canStartTrackRef.current(targetSong)) {
      return;
    }

    setCurrentIndex(targetIndex);
    startVideo(targetSong.videoId);
  }, [queue, currentIndex, shuffle, shuffleOrder, repeat, replayCurrent, startVideo]);

  const next = useCallback(() => goToSibling(1), [goToSibling]);
  const previous = useCallback(() => goToSibling(-1), [goToSibling]);

  const toggleShuffle = () => {
    if (shuffle) {
      setShuffle(false);
      setShuffleOrder([]);
    } else {
      setShuffle(true);
      setShuffleOrder(createShuffleOrder(queue, currentIndex));
    }
  };

  const cycleRepeat = () => {
    setRepeat((previous) => {
      if (previous === 'off') return 'all';
      if (previous === 'all') return 'one';
      return 'off';
    });
  };

  const addToQueue = (song) => {
    if (!song?.videoId) return 'invalid';
    if (!queue.length || currentIndex < 0) {
      playFromPlaylist(song, [song]);
      return 'started';
    }
    if (queue.some((item) => item.videoId === song.videoId)) return 'duplicate';

    setQueue((previous) => [...previous, song]);
    if (shuffle) {
      setShuffleOrder((previous) => (previous.includes(song.videoId) ? previous : [...previous, song.videoId]));
    }
    return 'added';
  };

  const playNextInQueue = (song) => {
    if (!song?.videoId) return 'invalid';
    if (!queue.length || currentIndex < 0) {
      playFromPlaylist(song, [song]);
      return 'started';
    }
    if (queue.some((item) => item.videoId === song.videoId)) return 'duplicate';

    const insertIndex = currentIndex + 1;
    const nextQueue = [...queue.slice(0, insertIndex), song, ...queue.slice(insertIndex)];
    setQueue(nextQueue);

    if (shuffle) {
      setShuffleOrder((previous) => {
        const currentId = queue[currentIndex]?.videoId;
        const currentPosition = previous.indexOf(currentId);
        if (currentPosition === -1) return [...previous, song.videoId];
        return [
          ...previous.slice(0, currentPosition + 1),
          song.videoId,
          ...previous.slice(currentPosition + 1),
        ];
      });
    }
    return 'queued-next';
  };

  const removeFromQueue = (index) => {
    if (index < 0 || index >= queue.length) return;
    const removedSong = queue[index];
    const nextQueue = queue.filter((_, itemIndex) => itemIndex !== index);

    let nextIndex = currentIndex;
    if (index < currentIndex) {
      nextIndex = currentIndex - 1;
    } else if (index === currentIndex) {
      nextIndex = nextQueue.length === 0 ? -1 : Math.min(index, nextQueue.length - 1);
    }

    setQueue(nextQueue);
    setCurrentIndex(nextIndex);
    setShuffleOrder((previous) => previous.filter((videoId) => videoId !== removedSong.videoId));

    if (index === currentIndex) {
      if (nextIndex >= 0 && nextQueue[nextIndex]) {
        startVideo(nextQueue[nextIndex].videoId);
      } else {
        stopPlayback();
      }
    }
  };

  const clearQueue = () => {
    setQueue([]);
    setCurrentIndex(-1);
    setShuffleOrder([]);
    stopPlayback();
  };

  const seekTo = useCallback((seconds) => {
    const parsed = Number(seconds);
    if (!Number.isFinite(parsed)) return;
    const upperBound = duration > 0 ? duration : parsed;
    const target = Math.max(0, Math.min(parsed, upperBound));
    const player = playerRef.current;
    if (!player || !playerReadyRef.current) return;
    try {
      player.seekTo(target, true);
      setCurrentTime(target);
    } catch {
      // Ignore seeks while the player is resetting.
    }
  }, [duration]);

  const seekBy = useCallback((offsetSeconds) => {
    const offset = Number(offsetSeconds);
    if (!Number.isFinite(offset) || offset === 0) return;
    const player = playerRef.current;
    let baseTime = currentTimeRef.current;
    if (player && playerReadyRef.current) {
      try {
        const liveTime = player.getCurrentTime?.();
        if (Number.isFinite(liveTime)) baseTime = liveTime;
      } catch {
        // Fall back to the most recent UI time if the player is transitioning.
      }
    }
    seekTo(baseTime + offset);
  }, [seekTo]);

  const changeVolume = (value) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    const nextVolume = Math.min(100, Math.max(0, Math.round(parsed)));
    setVolume(nextVolume);
    volumeRef.current = nextVolume;
    storeVolume(nextVolume);

    const player = playerRef.current;
    if (player && playerReadyRef.current) {
      try {
        if (muted && nextVolume > 0) {
          player.unMute();
          setMuted(false);
          mutedRef.current = false;
        }
        player.setVolume(nextVolume);
      } catch {
        // Volume is still retained locally.
      }
    }
  };

  const toggleMute = () => {
    const player = playerRef.current;
    const shouldUnmute = muted || volume === 0;

    if (shouldUnmute) {
      const nextVolume = volume === 0 ? 30 : volume;
      setMuted(false);
      mutedRef.current = false;
      setVolume(nextVolume);
      volumeRef.current = nextVolume;
      storeVolume(nextVolume);
      if (player && playerReadyRef.current) {
        try {
          player.setVolume(nextVolume);
          player.unMute();
        } catch {
          // Ignore transient player errors.
        }
      }
      return;
    }

    setMuted(true);
    mutedRef.current = true;
    if (player && playerReadyRef.current) {
      try {
        player.mute();
      } catch {
        // Ignore transient player errors.
      }
    }
  };

  const retry = () => {
    const song = currentSongRef.current;
    if (!song?.videoId) return;
    setPlaybackError('');
    setIsLoading(true);
    setCurrentTime(0);
    setDuration(0);

    const player = playerRef.current;
    if (!player || !playerReadyRef.current) {
      pendingVideoIdRef.current = song.videoId;
      initializePlayer(song.videoId);
      return;
    }

    loadedVideoIdRef.current = song.videoId;
    try {
      player.loadVideoById(song.videoId);
    } catch {
      setIsLoading(false);
      setIsPlaying(false);
      setPlaybackError('Playback could not be started. Please try again.');
    }
  };

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    mediaActionsRef.current = { play, pause, previous, next, seekTo, seekBy };
  }, [play, pause, previous, next, seekTo, seekBy]);

  useEffect(() => {
    // Mirror the existing YouTube player in navigator.mediaSession when supported.
    const controller = createMediaSessionController();
    mediaControllerRef.current = controller;
    controller.registerActionHandlers({
      play: () => mediaActionsRef.current.play?.(),
      pause: () => mediaActionsRef.current.pause?.(),
      previous: () => mediaActionsRef.current.previous?.(),
      next: () => mediaActionsRef.current.next?.(),
      seekTo: (seconds) => mediaActionsRef.current.seekTo?.(seconds),
      seekBy: (seconds) => mediaActionsRef.current.seekBy?.(seconds),
    });

    return () => {
      controller.cleanup();
      if (mediaControllerRef.current === controller) {
        mediaControllerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const controller = mediaControllerRef.current;
    if (!controller) return;
    controller.updateMetadata(currentSong);
    if (!currentSong) {
      controller.setPlaybackState('none');
      controller.clearPositionState();
    }
  }, [currentSong]);

  useEffect(() => {
    const controller = mediaControllerRef.current;
    if (!controller) return;
    if (!currentSong) {
      controller.setPlaybackState('none');
      return;
    }
    controller.setPlaybackState(isPlaying ? 'playing' : 'paused');
  }, [currentSong, isPlaying]);

  useEffect(() => {
    const controller = mediaControllerRef.current;
    if (!controller) return;
    if (!currentSong || !Number.isFinite(duration) || duration <= 0) {
      controller.clearPositionState();
      return;
    }
    controller.setPositionState({ duration, position: currentTime, playbackRate: 1 });
  }, [currentSong, currentTime, duration]);

  const upcoming = getUpcomingEntries({ queue, currentIndex, shuffle, shuffleOrder, repeat });

  return {
    hostRef,
    queue,
    currentIndex,
    currentSong,
    upcoming,
    shuffle,
    repeat,
    isReady,
    isPlaying,
    isLoading,
    currentTime,
    duration,
    volume,
    muted: muted || volume === 0,
    playbackError,
    playFromPlaylist,
    playCollection,
    playShuffled,
    playAtIndex,
    play,
    pause,
    togglePlay,
    next,
    previous,
    toggleShuffle,
    cycleRepeat,
    addToQueue,
    playNextInQueue,
    removeFromQueue,
    clearQueue,
    seekTo,
    changeVolume,
    toggleMute,
    retry,
  };
}
