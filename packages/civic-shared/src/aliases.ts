// Civic names for Paperclip concepts (institution = company, request = issue).
import {
  createCompanyInviteSchema,
  updateUserCompanyAccessSchema,
  createIssueWorkProductSchema,
  updateIssueWorkProductSchema,
} from "@paperclipai/shared";
import type {
  CompanyMembership,
  CompanySecret,
  CreateCompanyInvite,
  UpdateUserCompanyAccess,
  CreateIssueWorkProduct,
  UpdateIssueWorkProduct,
} from "@paperclipai/shared";

export type InstitutionMembership = CompanyMembership;
export type InstitutionSecret = CompanySecret;
export const createInstitutionInviteSchema = createCompanyInviteSchema;
export type CreateInstitutionInvite = CreateCompanyInvite;
export const updateUserInstitutionAccessSchema = updateUserCompanyAccessSchema;
export type UpdateUserInstitutionAccess = UpdateUserCompanyAccess;
export const createRequestWorkProductSchema = createIssueWorkProductSchema;
export const updateRequestWorkProductSchema = updateIssueWorkProductSchema;
export type CreateRequestWorkProduct = CreateIssueWorkProduct;
export type UpdateRequestWorkProduct = UpdateIssueWorkProduct;
