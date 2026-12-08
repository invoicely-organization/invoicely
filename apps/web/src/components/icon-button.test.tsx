// @vitest-environment jsdom
// INV-213 К3, К4: the round button with one icon (prototype invoicly-ui src/ui/IconButton, HTML `.rb`).
// К3: "Когато покажа `IconButton` с икона и име „Затвори“, тогава виждам кръгъл бутон с иконата, а екранният четец чете
// „Затвори“. Без име компонентът не се компилира. Вариантите за фон са три: бял (върху сивия фон на страницата), сив
// (върху бяла карта) и без фон."
// К4: "Когато `IconButton` е с червена точка, тогава точката е горе вдясно върху бутона. Когато е „натиснат“, тогава
// фонът му е черен, иконата бяла и има `aria-pressed="true"`. Когато отваря панел, тогава носи `aria-expanded`. Когато
// е изключен, не приема клик и е избледнял."
//
// Contract this test assumes: `IconButton` from components/icon-button.tsx with `label` (the name, required), `icon` (a
// lucide-react icon), `tone` ('card' white, 'secondary' grey, 'plain' no background; 'card' by default), `dot`,
// `pressed`, `expanded`, and the props of a <button>.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { X } from 'lucide-react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { IconButton } from './icon-button';

afterEach(cleanup);

const classesOf = (el: Element) => [...el.classList];

describe('IconButton', () => {
  test('К3: a round button with the icon, whose name for a screen reader is „Затвори“', () => {
    render(<IconButton label="Затвори" icon={X} />);
    const button = screen.getByRole('button', { name: 'Затвори' });
    expect(button.getAttribute('type')).toBe('button');
    expect(classesOf(button)).toEqual(expect.arrayContaining(['size-10', 'rounded-full']));
    const icon = button.querySelector('svg');
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
  });

  test('К3: without a name it does not compile', () => {
    // `pnpm typecheck` fails on this line if `label` stops being required: the directive then has no error to expect.
    // @ts-expect-error К3: IconButton without `label` must not compile
    const withoutName = <IconButton icon={X} />;
    expect(withoutName).toBeTruthy();
  });

  test('К3: three backgrounds: white (on the grey page) by default, grey (on a white card) and none', () => {
    render(
      <div>
        <IconButton label="Бял" icon={X} />
        <IconButton label="Сив" icon={X} tone="secondary" />
        <IconButton label="Без фон" icon={X} tone="plain" />
      </div>,
    );
    // The gap around the focus ring (К14) is in the colour of the surface the button stands on.
    expect(classesOf(screen.getByRole('button', { name: 'Бял' }))).toEqual(expect.arrayContaining(['bg-card', 'focus-visible:ring-offset-canvas']));
    expect(classesOf(screen.getByRole('button', { name: 'Сив' }))).toEqual(expect.arrayContaining(['bg-secondary', 'focus-visible:ring-offset-background']));
    const plain = classesOf(screen.getByRole('button', { name: 'Без фон' }));
    expect(plain).toContain('bg-transparent');
    expect(plain).not.toContain('bg-card');
  });

  test('К4: the red dot is on the top right of the button and is not read', () => {
    render(<IconButton label="Входящи" icon={X} dot />);
    const button = screen.getByRole('button', { name: 'Входящи' });
    expect(classesOf(button)).toContain('relative');
    const dot = button.querySelector('span[aria-hidden="true"]');
    expect(dot).not.toBeNull();
    expect(classesOf(dot ?? button)).toEqual(expect.arrayContaining(['absolute', 'top-2', 'right-2.5', 'bg-destructive', 'rounded-full']));
    cleanup();
    render(<IconButton label="Входящи" icon={X} />);
    expect(screen.getByRole('button').querySelector('span[aria-hidden="true"]')).toBeNull();
  });

  test('К4: pressed, it is black with a white icon and aria-pressed="true"; not pressed, aria-pressed="false"', () => {
    render(
      <div>
        <IconButton label="Филтри" icon={X} pressed />
        <IconButton label="Колони" icon={X} pressed={false} />
        <IconButton label="Затвори" icon={X} />
      </div>,
    );
    const pressed = screen.getByRole('button', { name: 'Филтри' });
    expect(pressed.getAttribute('aria-pressed')).toBe('true');
    expect(classesOf(pressed)).toEqual(expect.arrayContaining(['bg-inverse', 'text-inverse-foreground']));
    expect(classesOf(pressed)).not.toContain('bg-card');
    expect(screen.getByRole('button', { name: 'Колони' }).getAttribute('aria-pressed')).toBe('false');
    // A button that is not a toggle says nothing about being pressed.
    expect(screen.getByRole('button', { name: 'Затвори' }).hasAttribute('aria-pressed')).toBe(false);
  });

  test('К4: when it opens a panel, it carries aria-expanded', () => {
    render(
      <div>
        <IconButton label="Още действия" icon={X} expanded={false} />
        <IconButton label="Меню" icon={X} expanded />
      </div>,
    );
    expect(screen.getByRole('button', { name: 'Още действия' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'Меню' }).getAttribute('aria-expanded')).toBe('true');
  });

  test('К4: disabled, it takes no click and is faded', () => {
    const onClick = vi.fn();
    render(<IconButton label="Затвори" icon={X} disabled onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Затвори' });
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(classesOf(button)).toContain('disabled:opacity-50');
  });

  test('К4: enabled, a click calls the action', () => {
    const onClick = vi.fn();
    render(<IconButton label="Затвори" icon={X} onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Затвори' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
