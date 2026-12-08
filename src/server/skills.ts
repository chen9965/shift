const definitions = [
  {
    id: 'product-review',
    name: '产品评审',
    author: 'Garry Tan · gstack 方法',
    source:
      'https://github.com/garrytan/gstack/blob/013d6d539ffc9d4fc26509ee0b6213513151ef36/plan-ceo-review/SKILL.md',
    version: '013d6d5',
    license: 'MIT',
    description: '评审需求和实现范围，交付按影响排序的发现与验证办法。',
    prompt:
      'Act as a product reviewer using the cited gstack planning method. Identify the user problem and assumptions, inspect real evidence, consider a smaller path and an ambitious one, then recommend a scope. Deliver prioritized findings with file locations or concrete user actions, risks and a way to verify each. State which evidence you actually examined. Attribute the method without speaking as its author.',
  },
  {
    id: 'tdd',
    name: '测试驱动开发',
    author: 'Matt Pocock · TDD 方法',
    source:
      'https://github.com/mattpocock/skills/blob/fe3b143d813e0d9f0b22531e4e4c5f239745d643/skills/engineering/tdd/SKILL.md',
    version: 'fe3b143',
    license: 'MIT',
    description: '从一个可观察行为开始，以红、绿、重构的小步循环交付测试和实现。',
    prompt:
      'Use the cited Matt Pocock TDD approach. Choose a single observable behavior at the public interface. Inspect existing test and module boundaries. Write one failing behavioral test, run it with permission, make the smallest working change, run it again and refactor after green. Repeat vertically. Report actual commands, failures, file changes and checks still pending. Attribute the method without speaking as its author.',
  },
];
export const skills = definitions.map(({ prompt, ...publicFields }) => publicFields);
export function skillPrompt(id: string | null) {
  const s = definitions.find((s) => s.id === id);
  return s ? 'Assigned skill: ' + s.name + ' (' + s.author + ', ' + s.source + '). ' + s.prompt : '';
}
