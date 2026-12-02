# Expression calculator

Five modules in `src/`, each exporting the names below. Stubs exist; replace them. Do not edit tests.

## Errors (`src/errors.mjs`, already written)
`ParseError(message, pos)` and `EvalError(message)` extend `Error`, with `.name` set to their class name; `ParseError` also has `.pos`.

## 1. `src/tokenize.mjs`: `tokenize(text) -> token[]`
Tokens: `{type:"num", value:Number, pos}`, `{type:"id", value:String, pos}`, `{type:"op", value:String, pos}` and a final `{type:"eof", pos}`. `pos` is the 0-based index of the token's first character. Whitespace (space, tab, newline) is skipped.
- Number: digits, optionally `.` followed by digits (`12`, `3.25`). `.5` and `1.` are not numbers: the `.` is an unexpected character.
- Identifier: a letter or `_`, then letters, digits or `_`.
- Operators: `+ - * / % ^ ( ) , =` and the two-character `<= >= == !=`, plus `< >`. Two-character forms win over one-character ones.
- Any other character throws `ParseError("unexpected character 'c'", pos)`.

## 2. `src/parse.mjs`: `parse(tokens) -> ast`
Nodes: `{type:"num", value}`, `{type:"var", name}`, `{type:"unary", op:"-", arg}`, `{type:"binary", op, left, right}`, `{type:"call", name, args}`, `{type:"assign", name, value}`.
Precedence, lowest to highest:
1. assignment `name = expr` (right-associative; only at the top of the expression, only with an identifier on the left; otherwise `ParseError("invalid assignment target", pos of the "=")`)
2. comparison `< > <= >= == !=` (left-associative)
3. `+ -` (left)
4. `* / %` (left)
5. unary `-` (prefix, may repeat)
6. `^` (right-associative, binds tighter than unary minus on its left: `-2^2` is `-(2^2)`, and `2^-1` is allowed: the right side of `^` may start with unary minus)
7. primary: number, variable, call `name(arg, arg...)` (zero or more arguments), parenthesised expression.
Errors, all `ParseError` with the offending token's `pos`: end of input where something is needed: `"unexpected end of input"`; a token that cannot start or continue an expression: `"unexpected token 'X'"` (X is the token value); a missing close parenthesis: `"expected ')'"`; leftover tokens after a complete expression: `"unexpected token 'X'"`.

## 3. `src/evaluate.mjs`: `evaluate(ast, env) -> number`
`env` is a plain object of variables; `assign` stores into it and returns the value. Comparisons give `1` or `0`. `/` and `%` by zero throw `EvalError("division by zero")`. `^` is `Math.pow`. Unknown variable: `EvalError("undefined variable: NAME")`.
Built-in functions: `min(...)` and `max(...)` (at least one argument), `abs(x)`, `sqrt(x)` (negative argument: `EvalError("domain")`), `round(x)` (half away from zero: `round(2.5)` is 3, `round(-2.5)` is -3). Unknown function: `EvalError("unknown function: NAME")`. Wrong argument count: `EvalError("arity: NAME")`.

## 4. `src/format.mjs`: `format(ast) -> string`
`num` -> `String(value)`; `var` -> name; `unary` -> `(-X)`; `binary` -> `(L op R)`; `call` -> `name(A, B)` (arguments joined by `", "`); `assign` -> `name = V`.

## 5. `src/calc.mjs`: `run(line, env = {}) -> result`
Trim; an empty line gives `{ok:true, value:null, text:""}`. Otherwise tokenize, parse, evaluate. Success: `{ok:true, value, text}` where `text` is `String(value)` for integers and `String(Number(value.toPrecision(12)))` otherwise. A `ParseError` gives `{ok:false, kind:"parse", message, pos}`; an `EvalError` gives `{ok:false, kind:"eval", message}`. Other errors are not caught.
