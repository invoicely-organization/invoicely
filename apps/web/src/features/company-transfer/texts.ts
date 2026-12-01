// Texts of the move of a company into another workspace (ADR-001 "14. Текстове и език"); INV-87 К1, К15–К18. The
// messages of the api (К2, К3, К10–К12) come from packages/shared and are shown as they are.
export const companyTransferTexts = {
  move: 'Премести в друга кантора',
  intro: (company: string) => `${company} минава в другата кантора с всичките си данни, щом неин член приеме.`,
  email: 'Имейл на член на другата кантора',
  send: 'Изпрати заявката',
  close: 'Отказ',
  sent: (email: string) => `Заявката е изпратена до ${email}.`,
  waiting: (email: string) => `Чака приемане от ${email}`,
  cancel: 'Откажи заявката',
  cancelled: 'Заявката е отменена.',
  rowTitle: (company: string, workspace: string) => `Заявка за преместване: ${company} от ${workspace}`,
  requestedAt: (date: string, time: string) => `поискана на ${date}, ${time}`,
  chip: 'чака приемане',
  accept: 'Приеми',
  decline: 'Откажи',
  accepted: (company: string) => `${company} е в твоята кантора.`,
  declined: 'Заявката е отказана.',
  failed: 'Не е записано. Опитай пак.',
  loadError: 'Заявката за преместване не се зареди',
  requestsLoadError: 'Заявките за преместване не се заредиха',
} as const;
