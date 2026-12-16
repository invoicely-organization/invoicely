import { createBankAccount, listBankAccounts, removeBankAccount, updateBankAccount } from './bank-accounts.ts';
import { createCompany, getCompany, listCompanies, updateCompany } from './companies.ts';
import {
  checkCounterpartyVies,
  createCounterparty,
  getCounterparty,
  listCounterparties,
  updateCounterparty,
} from './counterparties.ts';
import { getJob } from './jobs.ts';
import { createProduct, getNextProductCode, getProduct, listProducts, updateProduct } from './products.ts';
import {
  createIssuedInvoice,
  getIssuedInvoice,
  getIssuedInvoicePdf,
  issueInvoice,
  listIssuedInvoices,
  previewIssuedInvoice,
  updateIssuedInvoice,
} from './issued-invoices.ts';
import { getFileDownloadUrl, listVatTreatments } from './reference.ts';
import { lookupEik } from './registry.ts';
import type { ApiRoute } from './route.ts';
import { listSequences, setSequenceStartNumber } from './sequences.ts';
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
  // The number sequences and their start number.
  listSequences,
  setSequenceStartNumber,
  // The status of a long operation.
  getJob,
  // The products of a company. next-code before {productId}, so a router that matches in order does not read
  // "next-code" as an id.
  listProducts,
  createProduct,
  getNextProductCode,
  getProduct,
  updateProduct,
  // The bank accounts of a company.
  listBankAccounts,
  createBankAccount,
  updateBankAccount,
  removeBankAccount,
  // The counterparties of a company, the check of a VAT number in VIES and the lookup of an ЕИК (outside the company).
  listCounterparties,
  createCounterparty,
  getCounterparty,
  updateCounterparty,
  checkCounterpartyVies,
  lookupEik,
  // The sales invoices: the list, a draft, the preview of the sums, „Издай“ and the PDF. The preview before
  // {invoiceId}, so a router that matches in order does not read "preview" as an id.
  listIssuedInvoices,
  createIssuedInvoice,
  previewIssuedInvoice,
  getIssuedInvoice,
  updateIssuedInvoice,
  issueInvoice,
  getIssuedInvoicePdf,
];
