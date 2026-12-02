export class ParseError extends Error {
  constructor(message, pos) { super(message); this.name = "ParseError"; this.pos = pos; }
}
export class EvalError extends Error {
  constructor(message) { super(message); this.name = "EvalError"; }
}
