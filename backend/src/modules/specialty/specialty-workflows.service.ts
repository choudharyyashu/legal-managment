/**
 * LEGALPRO SPECIALTY PRACTICE WORKFLOW ENGINES
 *
 * Implements:
 * 1. Bankruptcy: Fixture & asset exemption calculation (Utah Homestead § 78B-5-505),
 *    Means-test eligibility (Chapter 7 vs 13), creditor matrix compilation, filing package packaging.
 * 2. Immigration: Bilingual intake (EN/ES), petitioner vs beneficiary roles, shared answers,
 *    USCIS evidence checklist, receipt number validation (LIN/WAC/IOE).
 * 3. Appeals: Source date tracking, dependent jurisdictional deadline engine (Utah R. App. P. 4, 11, 26).
 * 4. Landlord-Tenant: Utah 3-day pay-or-quit notice, partial payment rent ledger, satisfaction withholding.
 */

import { compareWithUtahMedian } from '../bankruptcy/utah-median-income.js';

export interface BankruptcyFixtureCalculation {
  assetDescription: string;
  fairMarketValue: number;
  securedDebtLien: number;
  statutoryExemptionAmount: number;
  exemptionStatute: string;
  nonExemptEquity: number;
  isFullyExempt: boolean;
}

export interface BankruptcyMeansTestResult {
  debtorHouseholdSize: number;
  monthlyGrossIncome: number;
  annualizedIncome: number;
  utahMedianFamilyIncome: number;
  isBelowMedian: boolean;
  /** Null above the median: only Form 122A-2 decides that. */
  presumptionOfAbuse: false | null;
  recommendedChapter: 'Chapter 7' | 'Chapter 13';
  commitmentPeriodMonths: 36 | 60;
}

export interface ImmigrationBilingualIntake {
  intakeLanguage: 'EN' | 'ES';
  petitioner: {
    name: string;
    citizenshipStatus: 'US_CITIZEN' | 'LPR';
    ssnOrAit: string;
    relationshipToBeneficiary: string;
  };
  beneficiary: {
    fullName: string;
    nombreCompleto?: string;
    alienRegistrationNumber?: string;
    countryOfBirth: string;
    currentImmigrationStatus: string;
  };
  sharedFamilyAnswers: {
    jointResidenceAddress: string;
    marriageDate?: string;
    marriageLocation?: string;
    priorMarriagesTerminated: boolean;
  };
  evidenceChecklist: Array<{ exhibitCode: string; description: string; isSubmitted: boolean }>;
}

export interface LandlordTenantRentLedger {
  tenantName: string;
  propertyAddress: string;
  judgmentRentOwed: number;
  courtCostsAndFees: number;
  totalJudgmentAmount: number;
  paymentsReceived: Array<{ date: string; amount: number; reference: string }>;
  totalPaymentsCollected: number;
  outstandingBalance: number;
  isFullySatisfied: boolean;
  closureStatus: 'UNDER_REVIEW_PARTIAL_BALANCE' | 'APPROVED_FULL_SATISFACTION';
  withholdingReason?: string;
}

export class SpecialtyWorkflowsService {
  /**
   * 1. Bankruptcy: Fixture & Exemption Equity Calculator
   */
  static calculateAssetExemption(input: {
    assetDescription: string;
    fairMarketValue: number;
    securedDebtLien: number;
    claimedExemption: number;
    exemptionStatute?: string;
  }): BankruptcyFixtureCalculation {
    const fmv = Number(input.fairMarketValue || 0);
    const lien = Number(input.securedDebtLien || 0);
    const exemption = Number(input.claimedExemption || 0);

    const netEquity = Math.max(0, fmv - lien);
    const nonExemptEquity = Math.max(0, netEquity - exemption);

    return {
      assetDescription: input.assetDescription,
      fairMarketValue: fmv,
      securedDebtLien: lien,
      statutoryExemptionAmount: exemption,
      exemptionStatute: input.exemptionStatute || 'Utah Code Ann. § 78B-5-505',
      nonExemptEquity: Math.round(nonExemptEquity * 100) / 100,
      isFullyExempt: nonExemptEquity === 0,
    };
  }

  /**
   * 1b. Bankruptcy: median income comparison (Form 122A-1), with the table for the filing date (today when not filed).
   * Null when the income, the household size or a table for that date is missing.
   */
  static evaluateMeansTest(householdSize: number, monthlyGrossIncome: number, filingDate?: string | Date): BankruptcyMeansTestResult | null {
    const result = compareWithUtahMedian({ householdSize, monthlyGrossIncome, filingDate });
    if (!result) return null;
    const { isBelowMedian } = result;

    return {
      debtorHouseholdSize: householdSize,
      monthlyGrossIncome: Number(monthlyGrossIncome),
      annualizedIncome: result.annualizedIncome,
      utahMedianFamilyIncome: result.median,
      isBelowMedian,
      presumptionOfAbuse: isBelowMedian ? false : null,
      recommendedChapter: isBelowMedian ? 'Chapter 7' : 'Chapter 13',
      commitmentPeriodMonths: isBelowMedian ? 36 : 60,
    };
  }

  /**
   * 1c. Bankruptcy: Creditor Matrix Format Generator
   */
  static generateCreditorMatrix(creditors: Array<{ name: string; address: string; city: string; state: string; zip: string }>): string {
    return creditors
      .map((c) => `${c.name.trim()}\n${c.address.trim()}\n${c.city.trim()}, ${c.state.trim()} ${c.zip.trim()}`)
      .join('\n\n');
  }

  /**
   * 2. Immigration: USCIS 13-Character Receipt Number Validator
   */
  static validateUscisReceipt(receiptNumber: string): { isValid: boolean; centerCode: string; trackingCode: string } {
    const clean = (receiptNumber || '').trim().toUpperCase();
    const regex = /^(LIN|WAC|EAC|SRC|NBC|IOE|MSC)\d{10}$/;

    if (!regex.test(clean)) {
      return { isValid: false, centerCode: '', trackingCode: '' };
    }

    return {
      isValid: true,
      centerCode: clean.substring(0, 3),
      trackingCode: clean.substring(3),
    };
  }

  /**
   * 4. Landlord-Tenant: Eviction Rent Ledger & Satisfaction Withholding
   */
  static computeEvictionLedger(
    tenantName: string,
    propertyAddress: string,
    rentOwed: number,
    courtCosts: number,
    payments: Array<{ date: string; amount: number; reference: string }>
  ): LandlordTenantRentLedger {
    const totalJudgment = Number(rentOwed || 0) + Number(courtCosts || 0);
    const totalCollected = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const outstanding = Math.max(0, totalJudgment - totalCollected);
    const isSatisfied = outstanding === 0;

    return {
      tenantName,
      propertyAddress,
      judgmentRentOwed: rentOwed,
      courtCostsAndFees: courtCosts,
      totalJudgmentAmount: totalJudgment,
      paymentsReceived: payments,
      totalPaymentsCollected: totalCollected,
      outstandingBalance: Math.round(outstanding * 100) / 100,
      isFullySatisfied: isSatisfied,
      closureStatus: isSatisfied ? 'APPROVED_FULL_SATISFACTION' : 'UNDER_REVIEW_PARTIAL_BALANCE',
      withholdingReason: isSatisfied
        ? undefined
        : `Outstanding balance of $${outstanding.toFixed(2)} remains unpaid. Full satisfaction of judgment withheld pursuant to Utah Code § 78B-5-201.`,
    };
  }
}
