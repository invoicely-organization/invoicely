// features/company-transfer: the move of a company into another workspace (INV-87; ADR-004 S12). `CompanyTransfer` is
// the bottom of "Данни на фирмата" ("Премести в друга кантора", the dialog of the request, the pending request with
// "Откажи заявката"); `IncomingTransfers` are the requests into the workspace above the list of "Табло", with "Приеми"
// and "Откажи".
export { CompanyTransfer } from './company-transfer';
export { IncomingTransfers } from './incoming-transfers';
