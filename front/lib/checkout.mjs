/** A synchronous gate: React's asynchronous state updates cannot prevent double clicks. */
export class CheckoutAttempt {
  key = '';
  payload = null;
  pending = false;
  uncertain = false;
  get locked() { return this.pending || this.uncertain; }
  begin(payload, key) {
    if (this.pending) throw new Error('A checkout is already in progress');
    if (!this.uncertain) {
      this.key = key;
      this.payload = JSON.parse(JSON.stringify(payload));
    }
    this.pending = true;
    return {key:this.key, payload:JSON.parse(JSON.stringify(this.payload))};
  }
  fail(status) {
    this.pending = false;
    this.uncertain = this.uncertain || !status || status >= 500;
    if (!this.uncertain) { this.key = ''; this.payload = null; }
  }
  clear() { this.pending=false; this.uncertain=false; this.key=''; this.payload=null; }
  restore(key, payload) {
    if (typeof key !== 'string' || !/^[a-f0-9-]{36}$/i.test(key) || !payload || !Array.isArray(payload.items)) throw new Error('Invalid saved checkout');
    this.key=key; this.payload=JSON.parse(JSON.stringify(payload)); this.pending=false; this.uncertain=true;
  }
}
