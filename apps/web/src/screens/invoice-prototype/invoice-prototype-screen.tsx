/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway (branch prototype/faktura-za-prodazhba, never merged).
// Question: what should the sector „Фактура за продажба“ look like? Three variants that differ in layout and in what is
// the main thing on the screen, switchable with ?v= on /prototype/faktura, inside the frame A of the access prototype
// (?frame=A: the sections of today in a flat list; ?frame=A+: all sections of the product in folding groups):
//   1 „Листът е формата“: the printed page is written in place.
//   2 „Форма и преглед“: a form in steps, a live preview with the sums and what is missing beside it.
//   3 „Регистърът е главен“: the list never leaves the screen, a document opens in a panel beside it.
// Контрагенти, Продукти и услуги and Номерация are the same in all three. The data is in memory (invoice-store.ts).
import { useEffect, useState } from 'react';
import { PrototypeSwitcher } from '../../components/prototype-switcher';
import { VariantA } from '../access-prototype/variant-a';
import { usePrototypeNav } from '../access-prototype/use-prototype-nav';
import { useWorld } from '../access-prototype/prototype-store';
import { KIND_NAME, actions, docsOf, gapsOf, productsOf, totalsOf, useInvoiceWorld } from './invoice-store';
import { CounterpartiesSection, NumberingSection, ProductsSection, date, money, useInvoiceNav } from './shared';
import { Variant1Sales } from './variant-1';
import { Variant2Sales } from './variant-2';
import { Variant3Sales } from './variant-3';

const VARIANTS = [
  { key: '1', name: 'Листът е формата' },
  { key: '2', name: 'Форма и преглед' },
  { key: '3', name: 'Регистърът е главен' },
] as const;

const COMPANIES = [
  { id: 'c-futurex', label: 'Фючър Екс: с документи' },
  { id: 'c-dimi', label: 'Дими Консулт: празна' },
] as const;

export function InvoicePrototypeScreen() {
  const frame = usePrototypeNav();
  const nav = useInvoiceNav();
  const access = useWorld();
  const w = useInvoiceWorld();
  const [showState, setShowState] = useState(false);
  const select = 'h-7 rounded-md bg-white/10 px-2 text-xs text-white [&>option]:text-black';

  // Opened without an address: Йоан, in his company with documents, on its invoices.
  useEffect(() => {
    if (frame.screen === 'login' && new URLSearchParams(window.location.search).get('screen') === null) frame.go({ persona: 'yoan', screen: 'company', company: 'c-futurex', section: 'sales' });
  });

  const renderSection = (companyId: string, section: string) => {
    const companyName = access.companies.find((c) => c.id === companyId)?.name ?? '';
    const props = { companyId, companyName };
    if (section === 'sales') return nav.v === '2' ? <Variant2Sales {...props} /> : nav.v === '3' ? <Variant3Sales {...props} /> : <Variant1Sales {...props} />;
    if (section === 'counterparties') return <CounterpartiesSection {...props} />;
    if (section === 'products') return <ProductsSection {...props} />;
    if (section === 'numbering') return <NumberingSection {...props} />;
    return null;
  };

  const companyId = frame.company ?? 'c-futurex';
  const docs = docsOf(w, companyId);

  return (
    <>
      <VariantA sectionsAt={nav.frame === 'A+' ? 'grown' : 'side'} renderSection={renderSection} />
      {showState && (
        <div className="fixed right-4 bottom-20 z-[100] max-h-[60vh] w-[30rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl bg-black/90 p-4 text-xs text-white shadow-lg">
          <p className="mb-2 font-semibold">
            Документи на фирмата, {docs.length} · продукти {productsOf(w, companyId).length} · пропуски {gapsOf(w, companyId).length}
          </p>
          <table className="w-full">
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="border-t border-white/10">
                  <td className="py-1 pr-2 font-mono">{d.number}</td>
                  <td className="py-1 pr-2">{KIND_NAME[d.kind]}</td>
                  <td className="py-1 pr-2">{d.status}</td>
                  <td className="py-1 pr-2">{d.kind === 'proforma' || d.status !== 'issued' ? '' : d.paid ? `платена ${date(d.paidOn)}` : 'неплатена'}</td>
                  <td className="py-1 pr-2">{d.buyer === undefined ? 'без снимка' : 'снимка'}</td>
                  <td className="py-1 text-right">{money(totalsOf(d).total, d.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PrototypeSwitcher variants={VARIANTS} current={nav.v} onChange={(v) => nav.go({ v })}>
        <select aria-label="Рамка" className={select} value={nav.frame} onChange={(e) => nav.go({ frame: e.target.value })}>
          <option value="A">Рамка A</option>
          <option value="A+">Рамка A+</option>
        </select>
        <select aria-label="Фирма" className={select} value={companyId} onChange={(e) => frame.go({ screen: 'company', company: e.target.value, section: 'sales' })}>
          {COMPANIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <button type="button" className="rounded-md px-2 py-1 hover:bg-white/15" onClick={() => setShowState(!showState)}>
          Състояние
        </button>
        <button
          type="button"
          className="rounded-md px-2 py-1 hover:bg-white/15"
          onClick={() => {
            actions.reset();
            nav.go({ doc: '' });
          }}
        >
          Начални данни
        </button>
      </PrototypeSwitcher>
    </>
  );
}
