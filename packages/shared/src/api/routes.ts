import { createBankAccount, listBankAccounts, removeBankAccount, updateBankAccount } from './bank-accounts.ts';
import { createCompany, getCompany, listCompanies, updateCompany } from './companies.ts';
import {
  checkCounterpartyVies,
  createCounterparty,
  getCounterparty,
  listCounterparties,
  updateCounterparty,
} from './counterparties.ts';
import {
  confirmExpense,
  deleteExpense,
  dismissExpenseProblem,
  getExpense,
  listConfirmedExpenses,
  listPendingExpenses,
  moveExpense,
  rejectExpense,
  reopenExpense,
  rescanExpense,
  updateExpense,
  uploadExpense,
} from './expenses.ts';
import { getJob } from './jobs.ts';
import { listOwed } from './owed.ts';
import { createProduct, getNextProductCode, getProduct, getProductPrice, listProducts, updateProduct } from './products.ts';
import { getFileDownloadUrl, listVatTreatments } from './reference.ts';
import { lookupEik, lookupVatNumber } from './registry.ts';
import type { ApiRoute } from './route.ts';
import {
  createInvoiceByProforma,
  createReplacementDocument,
  createSalesDocument,
  createSalesNote,
  deleteSalesDocument,
  getSalesDocument,
  getSalesDocumentPdf,
  getSalesDocumentUbl,
  issueSalesDocument,
  listSalesDocuments,
  setSalesDocumentPayment,
  updateSalesDocument,
  voidSalesDocument,
  voidSalesNumber,
} from './sales-documents.ts';
import { getSalesDocumentSheet, getVoidingProtocolPdf } from './sales-document-sheet.ts';
import {
  acceptInvitation,
  cancelInvitation,
  changeMemberCompanies,
  createInvitation,
  getInvitationCard,
  listInvitations,
  listMembers,
  removeMember,
} from './team.ts';
import { getMe, getWorkspace, renameWorkspace } from './workspaces.ts';

// The registry of the routes. Every route of the API under /api/v1 is one record here: a change of a route is followed
// by `pnpm contract:build`.
export const routes: readonly ApiRoute[] = [
  // The user and his workspace, its members and invitations.
  getMe,
  getWorkspace,
  renameWorkspace,
  listMembers,
  changeMemberCompanies,
  removeMember,
  listInvitations,
  createInvitation,
  cancelInvitation,
  getInvitationCard,
  acceptInvitation,
  // The companies of the workspace.
  listCompanies,
  createCompany,
  getCompany,
  updateCompany,
  // The read-only reference routes of a company: the VAT rates and the download link of a file.
  listVatTreatments,
  getFileDownloadUrl,
  // The status of a long operation.
  getJob,
  // The products of a company. next-code before {productId}, so a router that matches in order does not read
  // "next-code" as an id.
  listProducts,
  createProduct,
  getNextProductCode,
  getProduct,
  getProductPrice,
  updateProduct,
  // The bank accounts of a company.
  listBankAccounts,
  createBankAccount,
  updateBankAccount,
  removeBankAccount,
  // The counterparties of a company, the check of a VAT number in VIES and the lookups of an ЕИК and of a VAT number of
  // the EU (outside the company).
  listCounterparties,
  createCounterparty,
  getCounterparty,
  updateCounterparty,
  checkCounterpartyVies,
  lookupEik,
  lookupVatNumber,
  // „Дължи“: what each counterparty owes on its sales documents.
  listOwed,
  // The sales documents: the register, a new draft, „Анулирай номера“, one document, its change, „Изтрий“, „Издай“,
  // its payment and its PDF. The void number before {documentId}, so a router that matches in order does not read
  // "void-number" as an id.
  listSalesDocuments,
  createSalesDocument,
  voidSalesNumber,
  getSalesDocument,
  updateSalesDocument,
  deleteSalesDocument,
  issueSalesDocument,
  setSalesDocumentPayment,
  getSalesDocumentPdf,
  // „Покажи документа“ and the protocol of the voiding of a void document.
  getSalesDocumentSheet,
  getVoidingProtocolPdf,
  getSalesDocumentUbl,
  // „Анулирай“, and the drafts made from another document: a note to an invoice, an invoice by a proforma, a new
  // document in the place of a void one.
  voidSalesDocument,
  createSalesNote,
  createInvoiceByProforma,
  createReplacementDocument,
  // The expenses: the upload of a file, what is being scanned or awaits a confirmation, and the drawer of one: its
  // form, „Вярно е“ on a warning, „Сканирай наново“ and „Потвърди“; the table of the confirmed ones.
  uploadExpense,
  listPendingExpenses,
  getExpense,
  updateExpense,
  dismissExpenseProblem,
  confirmExpense,
  listConfirmedExpenses,
  rescanExpense,
  rejectExpense,
  reopenExpense,
  deleteExpense,
  moveExpense,
];
