import { isDeepStrictEqual } from 'node:util';
import { getQuickJS } from 'quickjs-emscripten';

export function candidate(answer) {
  const fenced = [...answer.matchAll(/^```(?:javascript|js|mjs)?[^\S\r\n]*\r?\n([\s\S]*?)^```/gim)];
  return (fenced.length === 1 ? fenced[0][1] : answer).trim();
}

export async function judge(code, cases) {
  const wasm = await getQuickJS();
  let passed = 0;
  const checks = [];
  for (const test of cases) {
    const runtime = wasm.newRuntime();
    runtime.setMemoryLimit(16 * 1024 * 1024);
    runtime.setMaxStackSize(512 * 1024);
    const deadline = performance.now() + 500;
    runtime.setInterruptHandler(() => performance.now() >= deadline);
    const vm = runtime.newContext();
    let ok = false;
    try {
      const compile = vm.evalCode(code + '\n;typeof solve === "function"', 'candidate.js');
      if (compile.error) {
        compile.error.dispose();
      } else {
        const callable = vm.dump(compile.value);
        compile.value.dispose();
        if (callable) {
          const result = vm.evalCode('solve(...' + JSON.stringify(test.args) + ')', 'case.js');
          if (result.error) {
            const error = vm.dump(result.error);
            result.error.dispose();
            ok =
              test.throws === true &&
              !/interrupted|out of memory|stack overflow/i.test(String(error?.message ?? error));
          } else {
            const value = vm.dump(result.value);
            result.value.dispose();
            ok = !test.throws && isDeepStrictEqual(value, test.want);
          }
        }
      }
    } finally {
      vm.dispose();
      runtime.dispose();
    }
    if (ok) passed++;
    checks.push(ok);
  }
  return { passed, total: cases.length, accepted: passed === cases.length, checks };
}
