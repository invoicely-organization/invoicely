/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway (branch prototype/razhod-ot-skanirana-faktura, never merged). Run: `pnpm prototype:razhod`.
// Question: how does a person upload a document, and how do they check the expense the AI filled from it, with the
// errors (cannot be confirmed like this) and the warnings (check) beside the picture? Three variants, switchable with
// ?v= on /c/<company>/expenses, inside the real frame A+ of main (the mode "prototype" of Vite answers the api from
// the MSW mocks and has no login):
//   1 „Регистърът е главен“: files drop on the register; an expense opens in a wide panel, picture and whole form.
//   2 „Опашка: само проблемите“: a camera/drop step, then a queue checked one by one, a card per problem.
//   3 „Документът е формата“: a new file opens at once; the fields are fixed on the picture itself.
//   4 „Сглобен“: the blocks of 2 for what waits, the panel of 1, the tag of 3, a skeleton while the scan runs, and
//     the confirmed expenses in a table as the sales register.
// VERDICT (Yoan, 17.12.2026): variant 4. ADR-0003 stays: the items printed in the document are not kept and not shown;
// the person checks the rate lines against the picture.
// „Телефон“ in the bar shows the same address in a frame 375px wide. The data is in memory (expense-store.ts); no file
// is really read: an upload brings the next of a few drawn documents.
import { useState } from 'react';
import { PrototypeSwitcher } from '../../components/prototype-switcher';
import { STATUS_NAME, countsOf, useExpenses } from './expense-store';
import { useNav } from './shared';
import { Variant1 } from './variant-1';
import { Variant2 } from './variant-2';
import { Variant3 } from './variant-3';
import { Variant4 } from './variant-4';

const VARIANTS = [
  { key: '1', name: 'Регистърът е главен' },
  { key: '2', name: 'Опашка: само проблемите' },
  { key: '3', name: 'Документът е формата' },
  { key: '4', name: 'Сглобен: блокове и чекмедже' },
] as const;

export function ExpensePrototypeScreen() {
  const nav = useNav();
  const all = useExpenses();
  const [showState, setShowState] = useState(false);
  // Inside the phone frame the bar stays with the page around it.
  const framed = window.self !== window.top;
  const variant = nav.v === '2' ? <Variant2 /> : nav.v === '3' ? <Variant3 /> : nav.v === '4' ? <Variant4 /> : <Variant1 />;
  if (framed) return variant;

  const inside = new URLSearchParams(window.location.search);
  inside.delete('phone');
  inside.delete('doc');

  return (
    <>
      {!nav.phone && variant}
      {nav.phone && (
        <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-auto bg-neutral-800 p-4 pb-24">
          <iframe key={nav.v} title="Телефон, 375px" src={`${window.location.pathname}?${inside.toString()}`} className="box-content h-[740px] w-[375px] shrink-0 rounded-[2rem] border-8 border-black bg-white" />
        </div>
      )}
      {showState && (
        <div className="fixed right-4 bottom-20 z-[100] max-h-[60vh] w-[34rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl bg-black/90 p-4 text-xs text-white shadow-lg">
          <p className="mb-2 font-semibold">Разходите в паметта{nav.phone ? ' (на тази страница; рамката на телефона има свои)' : ''}</p>
          <table className="w-full">
            <tbody>
              {all.map((e) => {
                const { errors, warnings } = countsOf(e);
                return (
                  <tr key={e.id} className="border-t border-white/10">
                    <td className="py-1 pr-2 font-mono">{e.id}</td>
                    <td className="py-1 pr-2">{e.status === 'scanning' ? e.file.name : e.values.supplierName}</td>
                    <td className="py-1 pr-2">
                      {STATUS_NAME[e.status]}
                      {e.rejectReason === undefined || e.status !== 'rejected' ? '' : `: ${e.rejectReason}`}
                    </td>
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {errors} гр. · {warnings} пр.
                    </td>
                    <td className="py-1 text-right tabular-nums">{e.values.total}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <PrototypeSwitcher variants={VARIANTS} current={nav.v} onChange={(v) => nav.go({ v, doc: '' })}>
        <button type="button" aria-pressed={nav.phone} className="rounded-md px-2 py-1 hover:bg-white/15 aria-pressed:bg-white aria-pressed:text-black" onClick={() => nav.go({ phone: nav.phone ? '' : '1', doc: '' })}>
          Телефон
        </button>
        <button type="button" className="rounded-md px-2 py-1 hover:bg-white/15" onClick={() => setShowState(!showState)}>
          Състояние
        </button>
        <button type="button" className="rounded-md px-2 py-1 hover:bg-white/15" onClick={() => window.location.reload()}>
          Начални данни
        </button>
      </PrototypeSwitcher>
    </>
  );
}
