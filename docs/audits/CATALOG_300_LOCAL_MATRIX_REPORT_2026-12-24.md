# LegalPro — 300 Document Automations Local Matrix Report (2026-12-24)

> **Scope:** Safe, isolated, zero-DB-write local execution of all 300 `CAT-001`–`CAT-300` entries using `catalog-content.ts` + `DraftEngine` (`generateDocx`, `markDocxAsDraft`, `renderDocxToPdfWithPdfKit`).
> **LibreOffice installed locally:** `true` (PDF check used PDFKit renderer for fast deterministic validation of all 300 buffers; live Railway LibreOffice status is exposed via `GET /api/v1/health` after redeploy).
> **Reviewer:** `Automated Local Matrix Runner (No Live DB)` — this is an **automated local generation verification**, NOT attorney legal-wording approval or live production DB verification.

## Summary

| Metric | Count |
|---|---:|
| Total Catalog Entries | **300** |
| Valid DOCX Generated & Parsed | **300 / 300** |
| Valid PDF Generated (`%PDF`) | **300 / 300** |
| `[object Object]` Occurrences | **0** |
| Entries with 0 Wording Placeholders (Built-in Prose/Layout) | **14** |
| Entries Containing `[FIRM-APPROVED WORDING REQUIRED]` | **286** |
| **Passed (Local Matrix)** | **14** |
| **Needs Firm Wording** | **286** |
| **Blocked - External Provider** | **0** |
| **Failed** | **0** |

## 1. Failed Items

None — all **300 / 300** entries generated valid DOCX and PDF buffers with **`0`** `[object Object]` occurrences.

## 2. Blocked - External Provider Credentials (0 items)

None detected among entries without wording placeholders.

## 3. Needs Firm-Approved Legal Wording (286 items)

| ID | Title | Placeholder Count | Sections Requiring Firm Wording |
|---|---|---:|---|
| CAT-004 | Engagement letter and fee agreement | 6 | Scope of the work; Work not included; Fees, billing and costs; Client and firm responsibilities; Ending the representation; Agreement and signature text |
| CAT-005 | Contingency fee agreement | 6 | Claims covered; How the fee is calculated; Case costs and who bears them; Ending the representation; Required contingency fee disclosures; Agreement and signature text |
| CAT-006 | Limited scope engagement agreement | 6 | Included tasks; Work not included; Responsibilities that stay with the client; When the limited work ends; Informed consent to the limited scope; Agreement and signature text |
| CAT-007 | Conflict disclosure and proposed consent | 3 | Description of the conflict; Risks and alternatives explained; Consent text |
| CAT-008 | Nonengagement letter | 3 | Statement that no representation exists; Time limits notice; Closing instructions |
| CAT-009 | Referral letter to another attorney | 2 | Purpose and limits of the referral; Client consent to share information |
| CAT-011 | Client document request letter | 2 | Request text; How to respond and preserve originals |
| CAT-012 | Missing document reminder | 2 | Reminder text; Consequence of not responding |
| CAT-013 | Client status report | 2 | Status summary; Standard closing paragraph |
| CAT-014 | Appointment and hearing preparation letter | 1 | Preparation and conduct instructions |
| CAT-015 | Client authority confirmation | 2 | Decision and its terms; Client authority text |
| CAT-016 | Scope amendment letter | 3 | New or changed tasks; Fee changes; Effect on the original agreement |
| CAT-017 | Substitution of counsel consent packet | 2 | Substitution text; Client consent text |
| CAT-018 | Client file transfer inventory and receipt | 1 | Transfer and receipt text |
| CAT-019 | Closing letter | 4 | Outcome; Duties that remain with the client; File retention and return of originals; End of representation |
| CAT-020 | File retention review notice | 2 | Retention policy text; Client's options and response time |
| CAT-021 | Draft invoice | 2 | Payment terms; Billing questions and dispute text |
| CAT-022 | Account statement | 2 | Payment terms; Statement note |
| CAT-023 | Payment receipt | 1 | Receipt text |
| CAT-024 | Trust deposit acknowledgment | 1 | Trust deposit text |
| CAT-025 | Retainer replenishment request | 2 | Basis for the request; Consequence of not replenishing |
| CAT-026 | Expense reimbursement request | 1 | Approval text |
| CAT-027 | Client trust ledger statement | 1 | Trust statement note |
| CAT-028 | Earned fee transfer authorization | 2 | Basis for the transfer; Authorization text |
| CAT-029 | Trust refund authorization | 2 | Reason for the refund; Authorization text |
| CAT-030 | Three way reconciliation report | 1 | Reviewer certification text |
| CAT-031 | Litigation assessment memorandum | 4 | Confidentiality or work-product label; Claims and remedies; Defenses; Issues and risk |
| CAT-032 | Litigation hold notice to client | 3 | Duty to preserve; What to keep and what to stop deleting; Consequences of losing evidence |
| CAT-033 | Custodian preservation acknowledgment | 1 | Acknowledgment text |
| CAT-034 | Preservation demand to opposing party | 3 | Preservation demand; Evidence to be kept; Consequences of losing evidence |
| CAT-035 | Evidence collection instructions | 2 | Collection method and handling rules; Chain of custody text |
| CAT-036 | Witness interview questionnaire | 2 | Confidentiality or work-product label; Opening statement to the witness |
| CAT-037 | Witness interview memorandum | 2 | Confidentiality or work-product label; Attorney assessment |
| CAT-038 | Prefiling demand letter | 4 | Facts and basis of the claim; Relief demanded; Response time and next steps; Settlement communication label |
| CAT-039 | Contract notice and opportunity to cure | 4 | Contract clause and breach; Cure demanded; Reservation of rights; Delivery terms |
| CAT-040 | Complaint | 5 | Jurisdiction and venue; Factual allegations; Claims for relief; Relief requested; Signature block text |
| CAT-041 | Civil cover sheet | 1 | Official form: edition and source checked |
| CAT-042 | Summons | 1 | Official form: edition and source checked |
| CAT-043 | Service instruction packet | 2 | Service instructions; Proof of service requirements |
| CAT-044 | Waiver or acknowledgment of service packet | 2 | Waiver or acknowledgment text; Return instructions |
| CAT-045 | Service status and attempt report | 1 | Confidentiality or work-product label |
| CAT-046 | Answer | 5 | Responses to the allegations; Defenses; Relief requested; Signature block text; Certificate of service |
| CAT-047 | Counterclaim | 5 | Factual allegations; Claims for relief; Relief requested; Signature block text; Certificate of service |
| CAT-048 | Crossclaim | 4 | Factual allegations; Claim and its basis; Relief requested; Certificate of service |
| CAT-049 | Third party complaint | 4 | Factual allegations; Claim against the new party; Relief requested; Certificate of service |
| CAT-050 | Amended complaint | 4 | Amended allegations and claims; Relief requested; Statement of authority to amend; Certificate of service |
| CAT-051 | Amended answer and defenses | 3 | Amended responses and defenses; Statement of authority to amend; Certificate of service |
| CAT-052 | Stipulation extending response time | 2 | Stipulation text; Proposed order text |
| CAT-053 | Motion for extension of time | 4 | Grounds; Statement of consultation; Relief requested; Certificate of service |
| CAT-054 | Scheduling conference statement | 2 | Issues and positions; Statement format required by the court |
| CAT-055 | Discovery plan and proposed scheduling order | 2 | Discovery plan; Proposed order text |
| CAT-056 | Initial disclosure statement | 3 | Disclosure statements; Reservation text; Certificate of service |
| CAT-057 | Supplemental disclosure statement | 3 | Supplemental disclosure; Reservation text; Certificate of service |
| CAT-058 | Interrogatories | 3 | Definitions and instructions; Questions; Certificate of service |
| CAT-059 | Requests for production | 3 | Definitions and instructions; Requests; Certificate of service |
| CAT-060 | Requests for admission | 3 | Definitions and instructions; Requested admissions; Certificate of service |
| CAT-061 | Interrogatory responses and objections | 3 | General objections; Answers and objections; Certificate of service |
| CAT-062 | Production responses and objections | 3 | General objections; Responses and objections; Certificate of service |
| CAT-063 | Admission responses and objections | 3 | General objections; Responses; Certificate of service |
| CAT-064 | Discovery verification declaration | 1 | Declaration and signature text |
| CAT-065 | Supplemental discovery responses | 3 | Supplemental answers; Reservation text; Certificate of service |
| CAT-066 | Production cover letter and index | 2 | Production cover text; Confidentiality and clawback text |
| CAT-067 | Privilege log | 2 | Privilege basis for each entry; Log introduction |
| CAT-068 | Protective order stipulation and proposed order | 5 | Protected categories; Access and use limits; Designation procedure; Return or destruction; Proposed order text |
| CAT-069 | Confidentiality designation notice | 1 | Designation text |
| CAT-070 | Clawback request | 2 | Basis for the request; Return and nonuse demand |
| CAT-071 | Discovery deficiency letter | 2 | Deficiencies and cure requested; Conference request and next steps |
| CAT-072 | Meet and confer letter | 2 | Dispute and position; Conference request |
| CAT-073 | Discovery dispute statement | 4 | Issues and positions; Relief requested; Conference certification; Certificate of service |
| CAT-074 | Motion to compel | 5 | Facts and deficiencies; Argument; Relief requested; Conference certification; Certificate of service |
| CAT-075 | Subpoena for records | 3 | Official form: edition and source checked; Records commanded; Notice text required with the subpoena |
| CAT-076 | Subpoena for testimony | 2 | Official form: edition and source checked; Notice text required with the subpoena |
| CAT-077 | Subpoena objection or protective motion | 4 | Objections; Argument on burden and scope; Protection requested; Certificate of service |
| CAT-078 | Deposition notice | 3 | Notice text; Documents requested; Certificate of service |
| CAT-079 | Organizational deposition topics notice | 3 | Notice text; Topics; Certificate of service |
| CAT-080 | Deposition outline and exhibit list | 2 | Confidentiality or work-product label; Outline of questions |
| CAT-081 | Expert engagement letter | 4 | Scope of the work; Fees and billing; Confidentiality and independence; Agreement and signature text |
| CAT-082 | Expert disclosure statement | 3 | Opinions and their basis; Disclosure statement text; Certificate of service |
| CAT-083 | Motion and supporting memorandum | 4 | Relief requested; Statement of facts; Argument and authorities; Certificate of service |
| CAT-084 | Opposition memorandum | 3 | Response to the facts; Argument and authorities; Certificate of service |
| CAT-085 | Reply memorandum | 2 | Reply argument; Certificate of service |
| CAT-086 | Supporting declaration and exhibit packet | 2 | Statement of facts; Declaration and signature text |
| CAT-087 | Proposed order | 2 | Findings; Orders |
| CAT-088 | Hearing preparation memorandum | 3 | Confidentiality or work-product label; Issues and argument; Rulings to request |
| CAT-089 | Mediation statement | 3 | Confidentiality label; Claims, defenses and evidence; Settlement position |
| CAT-090 | Settlement agreement and release | 5 | Settlement terms and payment; Release; Conditions; General contract terms; Agreement and signature text |
| CAT-091 | Trial brief and issues statement | 5 | Claims and disputed issues; Authorities; Proof; Relief requested; Certificate of service |
| CAT-092 | Witness and exhibit lists | 3 | List format required by the court; Objections; Certificate of service |
| CAT-093 | Deposition designation and counterdesignation packet | 3 | Objections; Designation format required by the court; Certificate of service |
| CAT-094 | Jury instructions and verdict form packet | 3 | Proposed instructions; Verdict questions; Certificate of service |
| CAT-095 | Judgment fee cost and enforcement packet | 4 | Fee and cost request; Remedies selected; Official form: edition and source checked; Certificate of service |
| CAT-096 | Liability insurer letter of representation | 3 | Statement of representation; Contact with the client; Preservation and disclosure requests |
| CAT-097 | First party insurer letter of representation | 3 | Statement of representation; Notice of claim; Requests to the insurer |
| CAT-098 | Provider representation and record preservation letter | 2 | Statement of representation; Preservation request |
| CAT-099 | Employer representation and wage record request | 2 | Statement of representation; Records requested |
| CAT-100 | Client accident statement questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-101 | Incident fact summary | 1 | Confidentiality or work-product label |
| CAT-102 | Insurance coverage and limits request | 1 | Disclosure request and its basis |
| CAT-103 | Policy document and endorsement request | 1 | Policy request text |
| CAT-104 | Claim acknowledgment follow-up | 1 | Follow-up text |
| CAT-105 | Police or incident report request | 1 | Records request text |
| CAT-106 | Emergency dispatch record request | 2 | Records request text; Retention request |
| CAT-107 | Crash scene and camera preservation demand | 2 | Preservation demand; Consequences of losing evidence |
| CAT-108 | Vehicle inspection and evidence preservation letter | 2 | Preservation demand; Inspection terms |
| CAT-109 | Electronic vehicle data preservation request | 2 | Preservation demand; Download and handling terms |
| CAT-110 | Witness contact and statement request | 2 | Contact text and disclosure of whom the firm represents; Questions |
| CAT-111 | Photograph and video evidence request | 2 | Request text; Handling of originals |
| CAT-112 | Medical authorization packet | 3 | Authorization text; Expiry and right to revoke; Notice on further disclosure |
| CAT-114 | Itemized medical bill request | 1 | Billing records request text |
| CAT-115 | Imaging and diagnostic study request | 1 | Imaging request text |
| CAT-117 | Overdue medical request reminder | 2 | Reminder text; Next steps if records are not sent |
| CAT-118 | Medical request rejection response | 1 | Answer to the rejection |
| CAT-119 | Medical retrieval vendor assignment letter | 1 | Scope and confidentiality terms |
| CAT-120 | Medical chronology vendor instruction letter | 1 | Scope and confidentiality terms |
| CAT-121 | Medical bill review instruction letter | 1 | Scope and confidentiality terms |
| CAT-122 | Accident reconstruction expert instruction letter | 2 | Scope of the assignment; Confidentiality and independence |
| CAT-123 | Medical treatment chronology | 1 | Confidentiality or work-product label |
| CAT-124 | Medical expense summary | 1 | Confidentiality or work-product label |
| CAT-125 | Lost wage verification letter | 1 | Request and authorization text |
| CAT-126 | Self employment income loss questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-127 | Future care information request | 1 | Request text |
| CAT-128 | Client treatment update questionnaire | 1 | Introduction and confidentiality note |
| CAT-129 | Demand readiness report | 1 | Confidentiality or work-product label |
| CAT-130 | Settlement demand cover letter | 4 | Demand and basis of liability; Release offered; Consequences of no response; Settlement communication label |
| CAT-131 | Settlement demand narrative | 3 | Settlement communication label; Liability; Damages analysis |
| CAT-132 | Demand exhibit index | 1 | Index note |
| CAT-133 | Supplemental demand letter | 2 | Changes to the demand; Effect on the earlier demand |
| CAT-134 | Demand delivery and follow-up letter | 2 | Follow-up text; Next steps |
| CAT-135 | Offer and counteroffer summary | 1 | Confidentiality or work-product label |
| CAT-136 | Client settlement authority request | 3 | Attorney's explanation of the offer; Risks and alternatives explained; Client decision text |
| CAT-137 | Lien and reimbursement claim inquiry | 1 | Inquiry text |
| CAT-138 | Lien itemization and supporting document request | 1 | Request for support text |
| CAT-139 | Lien reduction proposal | 2 | Grounds for the reduction; Acceptance text |
| CAT-141 | Provider balance confirmation request | 1 | Request text |
| CAT-142 | Settlement release review checklist | 2 | Confidentiality or work-product label; Attorney's review of the release |
| CAT-145 | Client settlement approval and payment authorization | 3 | Approval of the settlement; Authorization to pay out the funds; Statement that the client understands |
| CAT-147 | Settlement performance and dismissal instructions | 1 | Performance and dismissal instructions |
| CAT-148 | Wrongful death beneficiary information questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-149 | Wrongful death allocation proposal | 3 | Confidentiality or work-product label; Allocation and its basis; Approvals needed |
| CAT-151 | Bankruptcy client questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-152 | Bankruptcy document request checklist | 1 | Request text |
| CAT-153 | Debtor identity and household worksheet | 1 | Confidentiality or work-product label |
| CAT-154 | Income and six month calculation worksheet | 2 | Confidentiality or work-product label; Calculation method and its source |
| CAT-155 | Monthly household budget worksheet | 1 | Confidentiality or work-product label |
| CAT-156 | Asset inventory and valuation worksheet | 1 | Confidentiality or work-product label |
| CAT-157 | Creditor and debt review worksheet | 1 | Confidentiality or work-product label |
| CAT-158 | Creditor mailing matrix | 1 | Format required by the district |
| CAT-159 | Official voluntary petition draft | 1 | Official form: edition and source checked |
| CAT-160 | Schedule A and B draft | 1 | Official form: edition and source checked |
| CAT-161 | Schedule C exemption draft | 2 | Official form: edition and source checked; Legal basis for each exemption |
| CAT-162 | Schedule D secured claims draft | 1 | Official form: edition and source checked |
| CAT-163 | Schedule E and F claims draft | 1 | Official form: edition and source checked |
| CAT-164 | Schedule G contracts and leases draft | 1 | Official form: edition and source checked |
| CAT-165 | Schedule H codebtors draft | 1 | Official form: edition and source checked |
| CAT-166 | Schedule I income draft | 1 | Official form: edition and source checked |
| CAT-167 | Schedule J expenses draft | 1 | Official form: edition and source checked |
| CAT-168 | Statement of financial affairs draft | 1 | Official form: edition and source checked |
| CAT-169 | Statement of intention draft | 1 | Official form: edition and source checked |
| CAT-170 | Means test official form package | 1 | Official form: edition and source checked |
| CAT-171 | Chapter 13 plan draft | 2 | Official form: edition and source checked; Plan terms |
| CAT-172 | Chapter 13 feasibility report | 2 | Confidentiality or work-product label; Calculation assumptions |
| CAT-173 | Chapter 11 initial case preparation worksheet | 1 | Confidentiality or work-product label |
| CAT-174 | Bankruptcy signature and verification packet | 1 | Declaration and signature text |
| CAT-175 | Pre filing inconsistency report | 1 | Confidentiality or work-product label |
| CAT-176 | Bankruptcy filing package index | 1 | Confidentiality or work-product label |
| CAT-177 | Emergency filing completion checklist | 2 | Confidentiality or work-product label; Deadlines confirmed by the attorney |
| CAT-178 | Amended bankruptcy schedule packet | 3 | Official form: edition and source checked; Notice of amendment text; Declaration and signature text |
| CAT-179 | Meeting of creditors preparation letter | 1 | Preparation and conduct instructions |
| CAT-181 | Trustee deficiency response letter | 1 | Explanation |
| CAT-182 | Reaffirmation review memorandum | 2 | Confidentiality or work-product label; Attorney's analysis |
| CAT-183 | Claim objection preparation packet | 3 | Grounds; Relief and notice; Certificate of service |
| CAT-184 | Discharge and case outcome letter | 2 | Meaning of the order; Instructions to the client |
| CAT-185 | Bankruptcy closure and outstanding obligation report | 1 | Confidentiality or work-product label |
| CAT-186 | Immigration case intake questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-187 | Petitioner information questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-188 | Beneficiary history questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-189 | Sponsor financial questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-190 | Employer immigration questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-191 | Immigration document request checklist | 1 | Request text |
| CAT-192 | Immigration identity and relationship summary | 1 | Confidentiality or work-product label |
| CAT-193 | Address employment and travel history worksheet | 1 | Confidentiality or work-product label |
| CAT-194 | Official Form G 28 draft | 1 | Official form: edition and source checked |
| CAT-195 | Official Form I 130 draft | 1 | Official form: edition and source checked |
| CAT-196 | Official Form I 130A draft | 1 | Official form: edition and source checked |
| CAT-197 | Official Form I 485 draft | 2 | Official form: edition and source checked; Reviewed answers |
| CAT-198 | Official Form I 765 draft | 1 | Official form: edition and source checked |
| CAT-199 | Official Form I 131 draft | 1 | Official form: edition and source checked |
| CAT-200 | Official Form I 864 draft | 1 | Official form: edition and source checked |
| CAT-201 | Official Form I 864A draft | 2 | Official form: edition and source checked; Obligations explained |
| CAT-202 | Official Form I 129 draft | 1 | Official form: edition and source checked |
| CAT-203 | Official Form I 140 draft | 1 | Official form: edition and source checked |
| CAT-204 | Official Form I 539 draft | 1 | Official form: edition and source checked |
| CAT-205 | Official Form I 751 draft | 1 | Official form: edition and source checked |
| CAT-206 | Official Form N 400 draft | 2 | Official form: edition and source checked; Reviewed answers |
| CAT-207 | Official Form I 589 draft | 2 | Official form: edition and source checked; Reviewed narrative |
| CAT-208 | Official Form I 918 draft | 1 | Official form: edition and source checked |
| CAT-209 | Official Form I 360 draft | 1 | Official form: edition and source checked |
| CAT-210 | Official Form I 601 draft | 2 | Official form: edition and source checked; Grounds and hardship statement |
| CAT-211 | Consular application preparation worksheet | 2 | Confidentiality or work-product label; Reviewed answers |
| CAT-212 | Immigration filing cover letter | 2 | Basis for the filing; Cover letter text |
| CAT-213 | Immigration exhibit index | 1 | Index note |
| CAT-214 | Translation certification packet | 1 | Translator certification text |
| CAT-215 | Client declaration draft | 3 | Statement of facts; Declaration and signature text; Interpreter statement |
| CAT-216 | Immigration missing information report | 1 | Confidentiality or work-product label |
| CAT-217 | Request for evidence response packet | 1 | Response to each request |
| CAT-218 | Interview preparation letter and checklist | 1 | Preparation and conduct instructions |
| CAT-219 | Immigration expiration and renewal notice | 2 | Next steps; Consequence of not renewing |
| CAT-221 | Estate and trust administration intake questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-222 | Heir and beneficiary information questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-223 | Estate document request letter | 2 | Request text; Handling of original documents |
| CAT-224 | Probate opening petition or application | 4 | Statement of facts and venue; Relief requested; Declaration and signature text; Notice text |
| CAT-225 | Fiduciary appointment acceptance packet | 1 | Acceptance and duties text |
| CAT-226 | Proposed fiduciary appointment order | 3 | Findings; Authority granted; Text required by the court |
| CAT-227 | Appointment notice packet | 2 | Notice text; Certificate of service |
| CAT-228 | Creditor notice packet | 2 | Notice text and dates; Publication and delivery instructions |
| CAT-229 | Asset and liability inventory | 1 | Declaration and signature text |
| CAT-230 | Asset valuation request letter | 1 | Scope of the valuation |
| CAT-231 | Bank and custodian authority letter | 2 | Statement of authority; Records and actions requested |
| CAT-232 | Estate property sale approval packet | 2 | Terms of the sale; Consent text |
| CAT-233 | Creditor claim review worksheet | 2 | Confidentiality or work-product label; Attorney's decision |
| CAT-234 | Claim allowance or objection notice | 2 | Decision and its basis; Procedure and dates |
| CAT-235 | Beneficiary accounting report | 1 | Accounting statement text |
| CAT-236 | Proposed interim distribution schedule | 2 | Confidentiality or work-product label; Conditions and approvals |
| CAT-237 | Beneficiary receipt and release | 3 | Receipt text; Release; Conditions |
| CAT-238 | Final distribution and reserve schedule | 2 | Allocation basis; Reserve text |
| CAT-239 | Final accounting and closing petition | 3 | Statement of the administration; Relief requested; Declaration and signature text |
| CAT-240 | Trustee acceptance and administration notice | 2 | Acceptance text; Notice to beneficiaries |
| CAT-241 | Trust asset funding and title checklist | 1 | Confidentiality or work-product label |
| CAT-242 | Trust distribution request and determination | 3 | Confidentiality or work-product label; Trust provisions applied; Trustee's decision |
| CAT-243 | Petition for trust instructions | 3 | Trust terms and issue; Directions requested; Declaration and signature text |
| CAT-244 | Probate or trust settlement agreement | 5 | Terms and allocations; Releases; Performance conditions; General contract terms; Agreement and signature text |
| CAT-245 | Fiduciary discharge and closure letter | 2 | End of authority; Duties that remain |
| CAT-246 | Family law intake questionnaire | 2 | Introduction and confidentiality note; Statement above the signature |
| CAT-247 | Divorce petition | 4 | Jurisdiction and grounds; Statement of facts; Relief requested; Declaration and signature text |
| CAT-248 | Divorce answer and counterpetition | 4 | Responses to the petition; Relief requested; Declaration and signature text; Certificate of service |
| CAT-249 | Temporary orders motion packet | 5 | Orders requested; Supporting facts; Proposed order text; Declaration and signature text; Certificate of service |
| CAT-250 | Financial declaration draft | 2 | Official form: edition and source checked; Declaration and signature text |
| CAT-251 | Mandatory financial disclosure index | 2 | Disclosure statement text; Certificate of service |
| CAT-252 | Marital asset and debt schedule | 1 | Confidentiality or work-product label |
| CAT-253 | Property division proposal | 2 | Settlement communication label; Proposal and its basis |
| CAT-254 | Parenting plan proposal | 3 | Parenting schedule and exchanges; Decision making and restrictions; Text required by the court |
| CAT-255 | Support calculation worksheet | 2 | Official form: edition and source checked; Confidentiality or work-product label |
| CAT-256 | Financial discovery request packet | 3 | Definitions and instructions; Requests; Certificate of service |
| CAT-257 | Custody evaluation instruction packet | 2 | Issues to evaluate; Confidentiality and permissions |
| CAT-258 | Family mediation statement | 3 | Confidentiality label; Positions; Settlement authority |
| CAT-259 | Divorce settlement stipulation | 5 | Property terms; Support terms; Parenting terms; Fees and performance; Agreement and signature text |
| CAT-260 | Findings conclusions and decree draft | 2 | Findings and conclusions; Decree terms |
| CAT-261 | Retirement division instruction letter | 2 | Award to be carried out; Confidentiality and scope |
| CAT-262 | Property transfer and compliance instructions | 2 | Duties and deadlines; General instructions |
| CAT-263 | Petition to modify decree | 4 | Change in circumstances and facts; Relief requested; Declaration and signature text; Certificate of service |
| CAT-264 | Motion to enforce family order | 4 | Violations; Remedies requested; Declaration and signature text; Certificate of service |
| CAT-265 | Family matter closing and compliance letter | 2 | Continuing duties; End of representation |
| CAT-266 | Criminal defense intake questionnaire | 2 | Introduction and confidentiality note; Warning not to discuss the case with others |
| CAT-267 | Notice of appearance and discovery demand | 3 | Appearance text; Discovery demand; Certificate of service |
| CAT-268 | Release condition review memorandum | 2 | Confidentiality or work-product label; Attorney's review |
| CAT-269 | Motion to modify release conditions | 3 | Grounds; Changes requested; Certificate of service |
| CAT-270 | Missing criminal discovery request | 2 | Basis for the request; Next steps |
| CAT-271 | Criminal investigation and witness instruction packet | 2 | Scope and restrictions; Confidentiality and work-product label |
| CAT-272 | Suppression motion packet | 4 | Facts of the search or statement; Argument and authorities; Relief requested; Certificate of service |
| CAT-273 | Criminal evidentiary motion packet | 3 | Issue and argument; Ruling requested; Certificate of service |
| CAT-274 | Plea offer comparison and advice memorandum | 3 | Confidentiality or work-product label; Exposure and consequences; Attorney's advice |
| CAT-275 | Client plea decision acknowledgment | 2 | Advice given; Client acknowledgment text |
| CAT-276 | Plea and disposition document packet | 3 | Official form: edition and source checked; Terms; Rights and waiver text |
| CAT-277 | Sentencing memorandum and mitigation index | 3 | Client history and mitigation; Sentence requested; Certificate of service |
| CAT-278 | Restitution review and objection packet | 3 | Objections and basis; Relief requested; Certificate of service |
| CAT-279 | Probation compliance and violation response packet | 3 | Response to the allegations; Action requested; Certificate of service |
| CAT-280 | Criminal outcome and postjudgment instructions | 2 | Obligations and dates; Further review rights |
| CAT-281 | Appellate intake and jurisdiction review memorandum | 2 | Confidentiality or work-product label; Jurisdiction and deadlines |
| CAT-282 | Notice of appeal or cross appeal | 2 | Notice text; Certificate of service |
| CAT-283 | Transcript order and record designation packet | 2 | Official form: edition and source checked; Certificate of service |
| CAT-284 | Appellate docketing statement | 3 | Official form: edition and source checked; Issues and history; Certificate of service |
| CAT-285 | Opening brief and addendum draft | 5 | Statement of issues; Statement of the case; Argument and authorities; Certificates required by the court; Certificate of service |
| CAT-286 | Appellate response brief draft | 4 | Response to the issues; Argument and authorities; Certificates required by the court; Certificate of service |
| CAT-287 | Appellate reply brief draft | 3 | Reply argument; Certificates required by the court; Certificate of service |
| CAT-288 | Oral argument preparation memorandum | 3 | Confidentiality or work-product label; Issues and likely questions; Relief to request |
| CAT-289 | Rehearing or certiorari petition draft | 4 | Grounds; Relief requested; Certificates required by the court; Certificate of service |
| CAT-290 | Mandate remand and client outcome instructions | 2 | Meaning of the decision; Next steps |
| CAT-291 | Landlord tenant intake and lease review worksheet | 2 | Confidentiality or work-product label; Attorney's lease review |
| CAT-292 | Rent and charge ledger statement | 1 | Ledger note |
| CAT-293 | Attorney selected termination or cure notice | 3 | Notice ground and cure terms; Notice text required by law; Delivery statement |
| CAT-294 | Notice service instructions and proof worksheet | 2 | Service instructions; Proof of service text |
| CAT-295 | Eviction complaint and filing packet | 4 | Factual allegations; Relief requested; Declaration and signature text; Text required by the court |
| CAT-296 | Tenant answer and defense preparation packet | 3 | Responses and defenses; Relief requested; Certificate of service |
| CAT-297 | Eviction hearing memorandum and exhibit index | 2 | Confidentiality or work-product label; Issues and argument |
| CAT-298 | Possession and monetary settlement stipulation | 4 | Possession and payment terms; Default terms; Releases; Agreement and signature text |
| CAT-299 | Possession enforcement instruction packet | 1 | Instructions to the officer |
