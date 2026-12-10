/*
 * Polyfills qui dépendent d'autres polyfills déjà chargés (AbortController…).
 */

/* ---------- AbortSignal.timeout / AbortSignal.any / signal.throwIfAborted ---------- */
(function () {
  var AS = window.AbortSignal;
  if (!AS) return;
  if (!AS.timeout) {
    AS.timeout = function (ms) {
      var ctrl = new AbortController();
      setTimeout(function () {
        var err = new Error('signal timed out');
        err.name = 'TimeoutError';
        ctrl.abort(err);
      }, ms);
      return ctrl.signal;
    };
  }
  if (!AS.any) {
    AS.any = function (signals) {
      var ctrl = new AbortController();
      for (var i = 0; i < signals.length; i++) {
        var s = signals[i];
        if (s.aborted) { ctrl.abort(s.reason); return ctrl.signal; }
      }
      for (var j = 0; j < signals.length; j++) {
        (function (sig) {
          sig.addEventListener('abort', function () { if (!ctrl.signal.aborted) ctrl.abort(sig.reason); });
        })(signals[j]);
      }
      return ctrl.signal;
    };
  }
  if (!AS.prototype.throwIfAborted) {
    AS.prototype.throwIfAborted = function () {
      if (this.aborted) {
        var err = this.reason || new Error('signal is aborted');
        if (!this.reason) err.name = 'AbortError';
        throw err;
      }
    };
  }
})();
