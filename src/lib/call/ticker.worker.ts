// A clock that keeps time in a background tab. Page timers slow to one per second when the tab is
// hidden, and to one per minute after five silent minutes; timers in a worker do not.
setInterval(() => postMessage(0), 200);
