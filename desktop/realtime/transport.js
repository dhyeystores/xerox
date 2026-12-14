const EventEmitter = require("events");

class RealtimeTransport extends EventEmitter {
  start() {
    throw new Error("start() must be implemented");
  }
  stop() {
    throw new Error("stop() must be implemented");
  }
}

module.exports = RealtimeTransport;
