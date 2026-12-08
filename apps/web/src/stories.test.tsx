// @vitest-environment jsdom
// INV-212 К4, К5: the one test for every story of apps/web. It finds each `*.stories.tsx` under apps/web/src by itself
// (a new file of stories is in the test without a change here), shows each story and runs axe on it.
// К4: "общият тест показва всяка история от всеки *.stories.tsx в apps/web/src и axe няма нарушения „serious“ или
// „critical“ в нито една."
// К5: "Когато добавя нов файл с история, която има бутон без име (само икона, без aria-label), тогава общият тест пада и
// казва коя история е. Когато сложа името, минава. (Тестът го доказва с пробна история, която не остава в кода.)"
//
// jsdom draws nothing, so axe cannot measure a contrast here: that rule is off in this file and runs in a real browser
// over the built Storybook, in e2e/storybook.test.mjs (К4 there).
import { composeStories, setProjectAnnotations, type Meta, type StoryObj } from '@storybook/react-vite';
import axe from 'axe-core';
import { X } from 'lucide-react';
import { beforeAll, describe, expect, test } from 'vitest';
import * as previewAnnotations from '../.storybook/preview';
import { Button } from './components/button';

// A file of stories: the default export describes the component, every other export is a story.
interface StoryFile {
  readonly default: Meta;
  readonly [story: string]: Meta | StoryObj;
}

// The decorators and parameters of .storybook/preview.tsx, so a story is shown here as Storybook shows it.
const project = setProjectAnnotations([previewAnnotations]);
beforeAll(project.beforeAll);

// Shows every story of the given files and returns one line for each serious or critical violation of axe, starting
// with the file and the story it is in. No lines: every story is clean.
async function storyViolations(files: Readonly<Record<string, StoryFile>>): Promise<string[]> {
  const lines: string[] = [];
  for (const [path, file] of Object.entries(files)) {
    for (const [name, Story] of Object.entries(composeStories(file))) {
      await Story.run();
      const { violations } = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
      for (const v of violations) {
        if (v.impact !== 'serious' && v.impact !== 'critical') continue;
        const where = v.nodes.map((n) => n.target.join(' ')).join(', ');
        lines.push(`${path} › ${name}: ${v.impact} ${v.id}: ${v.help} (${where})`);
      }
    }
  }
  return lines;
}

const storyFiles = import.meta.glob<StoryFile>('./**/*.stories.tsx', { eager: true });

describe('the stories of apps/web/src', () => {
  test('К4: the test finds the story files by itself, those of Button and Badge among them', () => {
    expect(Object.keys(storyFiles)).toEqual(
      expect.arrayContaining(['./components/button.stories.tsx', './components/badge.stories.tsx']),
    );
    for (const [path, file] of Object.entries(storyFiles)) {
      expect(Object.keys(composeStories(file)), `${path} has no story`).not.toHaveLength(0);
    }
  });

  // One run of axe per story (about 0.2 s each in jsdom), so the time grows with every new file of stories: the default
  // 5 s of vitest fails it on a loaded or slower machine (INV-213; INV-215: 29 stories took 4.9 s alone).
  test('К4: every story of every *.stories.tsx is shown and axe finds nothing serious or critical', { timeout: 120_000 }, async () => {
    expect(await storyViolations(storyFiles)).toEqual([]);
  });
});

// К5: the probe stories live only in this test; nothing is written into the tree.
describe('a story with a button without a name', () => {
  const probe = (label: string | undefined): Readonly<Record<string, StoryFile>> => ({
    './components/probe.stories.tsx': {
      default: { title: 'components/Probe', component: Button },
      IconOnly: {
        render: () => (
          <Button size="icon" variant="outline" aria-label={label}>
            <X />
          </Button>
        ),
      },
    },
  });

  test('К5: an icon button without aria-label fails the test, and the line names the story', async () => {
    const lines = await storyViolations(probe(undefined));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('./components/probe.stories.tsx › IconOnly');
    expect(lines[0]).toContain('critical button-name');
  });

  test('К5: with the name in aria-label the same story passes', async () => {
    expect(await storyViolations(probe('Затвори'))).toEqual([]);
  });
});
