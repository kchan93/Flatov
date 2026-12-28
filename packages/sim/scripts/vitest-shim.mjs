import assert from 'node:assert/strict';
import nodeTest from 'node:test';

function normalizeForEqual(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date || value instanceof RegExp) {
    return value;
  }
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => normalizeForEqual(item, seen));
  }
  if (value instanceof Map) {
    const out = new Map();
    for (const [k, v] of value.entries()) {
      out.set(normalizeForEqual(k, seen), normalizeForEqual(v, seen));
    }
    return out;
  }
  if (value instanceof Set) {
    const out = new Set();
    for (const v of value.values()) {
      out.add(normalizeForEqual(v, seen));
    }
    return out;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    const out = proto === null ? Object.create(null) : {};
    for (const key of Object.keys(value)) {
      if (value[key] !== undefined) {
        out[key] = normalizeForEqual(value[key], seen);
      }
    }
    return out;
  }
  return value;
}

function isDeepEqual(a, b) {
  try {
    assert.deepStrictEqual(normalizeForEqual(a), normalizeForEqual(b));
    return true;
  } catch {
    return false;
  }
}

function isStrictEqual(a, b) {
  try {
    assert.deepStrictEqual(a, b);
    return true;
  } catch {
    return false;
  }
}

function formatVal(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function checkThrown(fn, expected) {
  let threw = false;
  let err;
  try {
    fn();
  } catch (caught) {
    threw = true;
    err = caught;
  }
  if (!threw) {
    return { matched: false, detail: 'function did not throw' };
  }
  if (expected === undefined) {
    return { matched: true, detail: '' };
  }
  const message = err instanceof Error ? err.message : String(err);
  if (typeof expected === 'string') {
    return {
      matched: message.includes(expected),
      detail: `thrown message ${formatVal(message)} vs substring ${formatVal(expected)}`,
    };
  }
  if (expected instanceof RegExp) {
    return {
      matched: expected.test(message),
      detail: `thrown message ${formatVal(message)} vs pattern ${String(expected)}`,
    };
  }
  if (typeof expected === 'function') {
    return {
      matched: err instanceof expected,
      detail: `thrown error ${String(err)} vs constructor ${expected.name}`,
    };
  }
  if (expected instanceof Error) {
    return {
      matched: err instanceof expected.constructor && message === expected.message,
      detail: `thrown error ${formatVal(message)} vs ${formatVal(expected.message)}`,
    };
  }
  return { matched: isDeepEqual(err, expected), detail: `thrown value ${formatVal(err)}` };
}

function createMatchers(actual, inverted) {
  function check(pass, message) {
    const ok = inverted ? !pass : pass;
    if (!ok) {
      assert.fail(inverted ? `Expected NOT: ${message}` : message);
    }
  }

  return {
    toBe(expected) {
      check(
        Object.is(actual, expected),
        `Expected ${formatVal(actual)} to be ${formatVal(expected)}`
      );
    },
    toEqual(expected) {
      check(
        isDeepEqual(actual, expected),
        `Expected ${formatVal(actual)} to equal ${formatVal(expected)}`
      );
    },
    toStrictEqual(expected) {
      check(
        isStrictEqual(actual, expected),
        `Expected ${formatVal(actual)} to strictly equal ${formatVal(expected)}`
      );
    },
    toBeDefined() {
      check(actual !== undefined, `Expected ${formatVal(actual)} to be defined`);
    },
    toBeUndefined() {
      check(actual === undefined, `Expected ${formatVal(actual)} to be undefined`);
    },
    toBeNull() {
      check(actual === null, `Expected ${formatVal(actual)} to be null`);
    },
    toBeTruthy() {
      check(Boolean(actual), `Expected ${formatVal(actual)} to be truthy`);
    },
    toBeFalsy() {
      check(!actual, `Expected ${formatVal(actual)} to be falsy`);
    },
    toBeGreaterThan(expected) {
      check(
        typeof actual === 'number' && actual > expected,
        `Expected ${formatVal(actual)} to be > ${formatVal(expected)}`
      );
    },
    toBeGreaterThanOrEqual(expected) {
      check(
        typeof actual === 'number' && actual >= expected,
        `Expected ${formatVal(actual)} to be >= ${formatVal(expected)}`
      );
    },
    toBeLessThan(expected) {
      check(
        typeof actual === 'number' && actual < expected,
        `Expected ${formatVal(actual)} to be < ${formatVal(expected)}`
      );
    },
    toBeLessThanOrEqual(expected) {
      check(
        typeof actual === 'number' && actual <= expected,
        `Expected ${formatVal(actual)} to be <= ${formatVal(expected)}`
      );
    },
    toHaveLength(expected) {
      const length =
        actual instanceof Map || actual instanceof Set
          ? actual.size
          : actual !== null && actual !== undefined
            ? actual.length
            : undefined;
      check(
        length === expected,
        `Expected length ${formatVal(length)} to be ${formatVal(expected)}`
      );
    },
    toContain(expected) {
      let pass = false;
      if (typeof actual === 'string') {
        pass = actual.includes(String(expected));
      } else if (actual instanceof Set) {
        pass = actual.has(expected);
      } else if (actual !== null && actual !== undefined && typeof actual[Symbol.iterator] === 'function') {
        for (const item of actual) {
          if (Object.is(item, expected)) {
            pass = true;
            break;
          }
        }
      }
      check(pass, `Expected ${formatVal(actual)} to contain ${formatVal(expected)}`);
    },
    toContainEqual(expected) {
      let pass = false;
      if (actual !== null && actual !== undefined && typeof actual[Symbol.iterator] === 'function') {
        for (const item of actual) {
          if (isDeepEqual(item, expected)) {
            pass = true;
            break;
          }
        }
      }
      check(pass, `Expected ${formatVal(actual)} to contain equal ${formatVal(expected)}`);
    },
    toMatch(pattern) {
      const pass =
        typeof actual === 'string' &&
        (pattern instanceof RegExp ? pattern.test(actual) : actual.includes(String(pattern)));
      check(pass, `Expected ${formatVal(actual)} to match ${String(pattern)}`);
    },
    toThrow(expected) {
      assert.equal(typeof actual, 'function', 'toThrow requires a function');
      const res = checkThrown(actual, expected);
      check(res.matched, `Expected function to throw (${res.detail})`);
    },
    toBeCloseTo(expected, numDigits = 2) {
      const pass =
        typeof actual === 'number' &&
        typeof expected === 'number' &&
        Math.abs(actual - expected) < Math.pow(10, -numDigits) / 2;
      check(
        pass,
        `Expected ${formatVal(actual)} to be close to ${formatVal(expected)} (digits=${numDigits})`
      );
    },
  };
}

export function expect(actual) {
  const matchers = createMatchers(actual, false);
  Object.defineProperty(matchers, 'not', {
    enumerable: false,
    get() {
      return createMatchers(actual, true);
    },
  });
  return matchers;
}

export const describe = Object.assign(
  (name, fn) => nodeTest.describe(name, fn),
  {
    skip: (name, fn) => nodeTest.describe.skip(name, fn),
    only: (name, fn) => nodeTest.describe.only(name, fn),
  }
);

export const it = Object.assign(
  (name, fn) => nodeTest.it(name, fn),
  {
    skip: (name, fn) => nodeTest.it.skip(name, fn),
    only: (name, fn) => nodeTest.it.only(name, fn),
  }
);

export const test = Object.assign(
  (name, fn) => nodeTest.test(name, fn),
  {
    skip: (name, fn) => nodeTest.test.skip(name, fn),
    only: (name, fn) => nodeTest.test.only(name, fn),
  }
);

export const beforeEach = nodeTest.beforeEach;
export const afterEach = nodeTest.afterEach;
