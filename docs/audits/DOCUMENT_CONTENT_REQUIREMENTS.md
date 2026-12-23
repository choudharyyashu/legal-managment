# Document wording the firm must supply

The catalog has 300 documents. 14 print facts from the records only and need no legal text. **286 need wording from a licensed attorney**: 633 sections, of which 428 are the same in every matter and 205 are written for each matter. None is approved yet.

No wording was written by the software team. Until the attorney supplies it, a draft prints `[FIRM-APPROVED WORDING REQUIRED: ...]` and cannot be approved.

This list is made from `backend/src/modules/documents/catalog/catalog-specs.ts`. The files for the attorney are in `docs/document-templates/`: a Word file to write in and an Excel file with the full inventory.

## How to supply it

- **Same in every matter:** Documents > 300 Document Automations > Open > Legal wording. The attorney saves the text, reads it again and approves it.
- **Written for each matter:** the attorney writes it in the draft. Other roles are refused.
- **As a Word template:** an uploaded template for one of these 286 documents waits until the attorney approves it.

The section headings are proposals. The attorney may add, remove or rename them.

## Start with these

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-096 | Liability insurer letter of representation | Statement of representation, Contact with the client, Preservation and disclosure requests | Nothing | Nothing |
| CAT-112 | Medical authorization packet | Authorization text, Expiry and right to revoke, Notice on further disclosure | Nothing | Records covered |
| CAT-130 | Settlement demand cover letter | Demand and basis of liability, Release offered, Consequences of no response, Settlement communication label | Nothing | How to respond |
| CAT-145 | Client settlement approval and payment authorization | Approval of the settlement, Authorization to pay out the funds, Statement that the client understands | Nothing | Nothing |
| CAT-250 | Financial declaration draft | Official form: edition and source checked, Declaration and signature text | Nothing | Income, Expenses, Assets, Debts, Supporting documents |

## No wording needed

An attorney should still read each one once. In CAT-143 and CAT-144, please confirm the existing references to Rules 1.5(c) and 1.15.

| ID | Document | Practice area | Typed in for each draft |
|---|---|---|---|
| CAT-001 | Consultation confirmation | Firm intake and finance | Date, Time, Location, Instructions |
| CAT-002 | Prospective client questionnaire | Firm intake and finance | Nothing |
| CAT-003 | Conflict search report | Firm intake and finance | Terms searched, Sources read, Matches, Result |
| CAT-010 | Welcome letter and next steps | Firm intake and finance | Nothing |
| CAT-113 | Medical records request | Personal injury | Records requested |
| CAT-116 | Incomplete medical records follow-up | Personal injury | Request date, Still needed |
| CAT-140 | Lien payoff confirmation request | Personal injury | Lienholder, Agreed amount, Release terms, Payment instructions |
| CAT-143 | Settlement disbursement statement | Personal injury | Nothing |
| CAT-144 | Settlement deposit allocation sheet | Personal injury | Nothing |
| CAT-146 | Lien payment cover letter and receipt request | Personal injury | Payee, Amount, Claim or account, Payment reference, Release requested |
| CAT-150 | PI closing letter and final recovery summary | Personal injury | Remaining obligations, Your records |
| CAT-180 | Trustee document production cover letter | Bankruptcy | Your request, Request date, Documents enclosed, Not included, and why, Delivery |
| CAT-220 | Immigration outcome and next steps letter | Immigration | Decision, Decision date, Valid until, Conditions, Remaining actions, What you need to do |
| CAT-300 | Eviction judgment payment and closure letter | Landlord tenant | Tenant, Property, Possession outcome, Judgment amount, Payments received, Balance |

## Everything else, by practice area

### Firm intake and finance (26)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-004 | Engagement letter and fee agreement | Scope of the work, Work not included, Fees, billing and costs, Client and firm responsibilities, Ending the representation, Agreement and signature text | Nothing | Nothing |
| CAT-005 | Contingency fee agreement | Claims covered, How the fee is calculated, Case costs and who bears them, Ending the representation, Required contingency fee disclosures, Agreement and signature text | Nothing | Nothing |
| CAT-006 | Limited scope engagement agreement | Included tasks, Work not included, Responsibilities that stay with the client, When the limited work ends, Informed consent to the limited scope, Agreement and signature text | Nothing | Nothing |
| CAT-007 | Conflict disclosure and proposed consent | Risks and alternatives explained, Consent text | Description of the conflict | Affected clients |
| CAT-008 | Nonengagement letter | Statement that no representation exists, Time limits notice, Closing instructions | Nothing | Prospect, Consultation |
| CAT-009 | Referral letter to another attorney | Purpose and limits of the referral, Client consent to share information | Nothing | Recipient, Records approved for transfer |
| CAT-011 | Client document request letter | Request text, How to respond and preserve originals | Nothing | Recipient, Requested items, Periods, Attached documents |
| CAT-012 | Missing document reminder | Reminder text, Consequence of not responding | Nothing | Outstanding items, Previous request, Owner, Follow-up date |
| CAT-013 | Client status report | Standard closing paragraph | Status summary | Upcoming work, Outstanding requests |
| CAT-014 | Appointment and hearing preparation letter | Preparation and conduct instructions | Nothing | Event, Place, Attendance method, Attached documents |
| CAT-015 | Client authority confirmation | Client authority text | Decision and its terms | Approval method |
| CAT-016 | Scope amendment letter | Fee changes, Effect on the original agreement | New or changed tasks | Original agreement, Effective date, Attached documents |
| CAT-017 | Substitution of counsel consent packet | Substitution text, Client consent text | Nothing | Incoming or outgoing counsel (name), Outgoing and incoming counsel, Proceeding |
| CAT-018 | Client file transfer inventory and receipt | Transfer and receipt text | Nothing | Recipient, Selected records, Versions, Delivery evidence |
| CAT-019 | Closing letter | Duties that remain with the client, File retention and return of originals, End of representation | Outcome | Nothing |
| CAT-020 | File retention review notice | Retention policy text, Client's options and response time | Nothing | Holds, Proposed disposition, Reviewer |
| CAT-021 | Draft invoice | Payment terms, Billing questions and dispute text | Nothing | Time, Expenses, Adjustments |
| CAT-022 | Account statement | Payment terms, Statement note | Nothing | Payments, Credits, Balances, Dates |
| CAT-023 | Payment receipt | Receipt text | Nothing | Payer, Allocation, Method, Operating or trust destination |
| CAT-024 | Trust deposit acknowledgment | Trust deposit text | Nothing | Amount, Purpose, Deposit status |
| CAT-025 | Retainer replenishment request | Basis for the request, Consequence of not replenishing | Nothing | Requested amount, Payment route |
| CAT-026 | Expense reimbursement request | Approval text | Nothing | Vendor, Expense, Receipt, Payment destination |
| CAT-027 | Client trust ledger statement | Trust statement note | Nothing | Client allocations, Receipts, Disbursements, Running balance |
| CAT-028 | Earned fee transfer authorization | Basis for the transfer, Authorization text | Nothing | Earned fees, Approvers, Accounts, Attached documents |
| CAT-029 | Trust refund authorization | Authorization text | Reason for the refund | Holds, Payee, Amount |
| CAT-030 | Three way reconciliation report | Reviewer certification text | Nothing | Adjusted bank, Cash book, Client ledgers, Exceptions, Reviewer, Attached documents |

### Civil and commercial litigation (65)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-031 | Litigation assessment memorandum | Confidentiality or work-product label | Claims and remedies, Defenses, Issues and risk | Evidence gaps |
| CAT-032 | Litigation hold notice to client | Duty to preserve, What to keep and what to stop deleting, Consequences of losing evidence | Nothing | Custodians, Sources, Date ranges |
| CAT-033 | Custodian preservation acknowledgment | Acknowledgment text | Nothing | Custodian, Hold version, Acknowledgment method, Attached documents |
| CAT-034 | Preservation demand to opposing party | Preservation demand, Consequences of losing evidence | Evidence to be kept | Recipient, Incident |
| CAT-035 | Evidence collection instructions | Collection method and handling rules, Chain of custody text | Nothing | Custodian, Source, Format |
| CAT-036 | Witness interview questionnaire | Confidentiality or work-product label, Opening statement to the witness | Nothing | Nothing |
| CAT-037 | Witness interview memorandum | Confidentiality or work-product label | Attorney assessment | Notes, Source recording, Verified facts, Follow-up |
| CAT-038 | Prefiling demand letter | Response time and next steps, Settlement communication label | Facts and basis of the claim, Relief demanded | Recipient, Response date |
| CAT-039 | Contract notice and opportunity to cure | Reservation of rights, Delivery terms | Contract clause and breach, Cure demanded | Other contract party (name), Agreement |
| CAT-040 | Complaint | Signature block text | Jurisdiction and venue, Factual allegations, Claims for relief, Relief requested | Exhibits |
| CAT-041 | Civil cover sheet | Official form: edition and source checked | Nothing | Case type, Classifications |
| CAT-042 | Summons | Official form: edition and source checked | Nothing | Defendant |
| CAT-043 | Service instruction packet | Service instructions, Proof of service requirements | Nothing | Process server, Party, Address, Documents, Method |
| CAT-044 | Waiver or acknowledgment of service packet | Waiver or acknowledgment text, Return instructions | Nothing | Recipient, Pleading |
| CAT-045 | Service status and attempt report | Confidentiality or work-product label | Nothing | Party, Attempt, Method, Result, Supporting evidence |
| CAT-046 | Answer | Signature block text, Certificate of service | Responses to the allegations, Defenses, Relief requested | Client positions |
| CAT-047 | Counterclaim | Signature block text, Certificate of service | Factual allegations, Claims for relief, Relief requested | Nothing |
| CAT-048 | Crossclaim | Certificate of service | Factual allegations, Claim and its basis, Relief requested | Coparties |
| CAT-049 | Third party complaint | Certificate of service | Factual allegations, Claim against the new party, Relief requested | New party, Permission status, Service plan |
| CAT-050 | Amended complaint | Statement of authority to amend, Certificate of service | Amended allegations and claims, Relief requested | Operative pleading, Exhibits |
| CAT-051 | Amended answer and defenses | Statement of authority to amend, Certificate of service | Amended responses and defenses | Operative pleading |
| CAT-052 | Stipulation extending response time | Stipulation text, Proposed order text | Nothing | Affected deadline, Proposed date, Approval |
| CAT-053 | Motion for extension of time | Statement of consultation, Certificate of service | Grounds, Relief requested | Deadline |
| CAT-054 | Scheduling conference statement | Statement format required by the court | Issues and positions | Discovery needs, Witnesses, Proposed schedule |
| CAT-055 | Discovery plan and proposed scheduling order | Proposed order text | Discovery plan | Case tier or track, Proposed dates, Disputed items |
| CAT-056 | Initial disclosure statement | Reservation text, Certificate of service | Disclosure statements | Witnesses, Documents, Damages, Insurance, Source records |
| CAT-057 | Supplemental disclosure statement | Reservation text, Certificate of service | Supplemental disclosure | New material, Prior disclosure, Recipients, Version |
| CAT-058 | Interrogatories | Definitions and instructions, Certificate of service | Questions | Responding party, Limits |
| CAT-059 | Requests for production | Definitions and instructions, Certificate of service | Requests | Responding party, Custodians, Periods, Requested format |
| CAT-060 | Requests for admission | Definitions and instructions, Certificate of service | Requested admissions | Documents, Responding party |
| CAT-061 | Interrogatory responses and objections | General objections, Certificate of service | Answers and objections | Requesting party, Request text, Reviewer |
| CAT-062 | Production responses and objections | General objections, Certificate of service | Responses and objections | Requesting party, Request text, Responsive records, Production status |
| CAT-063 | Admission responses and objections | General objections, Certificate of service | Responses | Requesting party, Request text, Support, Reviewer |
| CAT-064 | Discovery verification declaration | Declaration and signature text | Nothing | Declarant, Approved response set |
| CAT-065 | Supplemental discovery responses | Reservation text, Certificate of service | Supplemental answers | Requesting party, Affected requests, New documents |
| CAT-066 | Production cover letter and index | Production cover text, Confidentiality and clawback text | Nothing | Recipients, Bates ranges, Files, Exclusions, Delivery route |
| CAT-067 | Privilege log | Log introduction | Privilege basis for each entry | Receiving counsel, Record identifiers, Participants, Dates |
| CAT-068 | Protective order stipulation and proposed order | Protected categories, Access and use limits, Designation procedure, Return or destruction, Proposed order text | Nothing | Nothing |
| CAT-069 | Confidentiality designation notice | Designation text | Nothing | Recipients, Documents, Designation, Governing order |
| CAT-070 | Clawback request | Return and nonuse demand | Basis for the request | Recipients, Affected files |
| CAT-071 | Discovery deficiency letter | Conference request and next steps | Deficiencies and cure requested | Responding counsel (name), Missing responses, Missing records |
| CAT-072 | Meet and confer letter | Conference request | Dispute and position | Opposing counsel (name), Prior efforts, Proposed agenda, Availability |
| CAT-073 | Discovery dispute statement | Conference certification, Certificate of service | Issues and positions, Relief requested | Conference history |
| CAT-074 | Motion to compel | Conference certification, Certificate of service | Facts and deficiencies, Argument, Relief requested | Service, Exhibits |
| CAT-075 | Subpoena for records | Official form: edition and source checked, Notice text required with the subpoena | Records commanded | Recipient, Dates, Production method |
| CAT-076 | Subpoena for testimony | Official form: edition and source checked, Notice text required with the subpoena | Nothing | Witness, Event, Location, Required materials |
| CAT-077 | Subpoena objection or protective motion | Certificate of service | Objections, Argument on burden and scope, Protection requested | Service |
| CAT-078 | Deposition notice | Notice text, Certificate of service | Documents requested | All counsel (name), Witness, Date, Place, Method |
| CAT-079 | Organizational deposition topics notice | Notice text, Certificate of service | Topics | Organization (name), Entity, Event details |
| CAT-080 | Deposition outline and exhibit list | Confidentiality or work-product label | Outline of questions | Witness, Source evidence, Selected exhibits |
| CAT-081 | Expert engagement letter | Scope of the work, Fees and billing, Confidentiality and independence, Agreement and signature text | Nothing | Expert, Materials, Deliverables, Review dates |
| CAT-082 | Expert disclosure statement | Disclosure statement text, Certificate of service | Opinions and their basis | Qualifications, Reports, Materials, Attached documents |
| CAT-083 | Motion and supporting memorandum | Certificate of service | Relief requested, Statement of facts, Argument and authorities | Evidence, Proposed schedule |
| CAT-084 | Opposition memorandum | Certificate of service | Response to the facts, Argument and authorities | Motion issues, Supporting evidence |
| CAT-085 | Reply memorandum | Certificate of service | Reply argument | Record references |
| CAT-086 | Supporting declaration and exhibit packet | Declaration and signature text | Statement of facts | Declarant, Referenced exhibits |
| CAT-087 | Proposed order | Nothing | Findings, Orders | Motion, Dates |
| CAT-088 | Hearing preparation memorandum | Confidentiality or work-product label | Issues and argument, Rulings to request | Briefs, Exhibits |
| CAT-089 | Mediation statement | Confidentiality label | Claims, defenses and evidence, Settlement position | Mediator (name), Evidence, Damages |
| CAT-090 | Settlement agreement and release | General contract terms, Agreement and signature text | Settlement terms and payment, Release, Conditions | Other party or counsel |
| CAT-091 | Trial brief and issues statement | Certificate of service | Claims and disputed issues, Authorities, Proof, Relief requested | Nothing |
| CAT-092 | Witness and exhibit lists | List format required by the court, Certificate of service | Objections | Witness records, Exhibits |
| CAT-093 | Deposition designation and counterdesignation packet | Designation format required by the court, Certificate of service | Objections | Transcript references, Clips, Designations, Attached documents |
| CAT-094 | Jury instructions and verdict form packet | Certificate of service | Proposed instructions, Verdict questions | Claims |
| CAT-095 | Judgment fee cost and enforcement packet | Official form: edition and source checked, Certificate of service | Fee and cost request, Remedies selected | Judgment, Fee records, Costs, Interest inputs |

### Personal injury (44)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-097 | First party insurer letter of representation | Statement of representation, Notice of claim, Requests to the insurer | Nothing | First party claim |
| CAT-098 | Provider representation and record preservation letter | Statement of representation, Preservation request | Nothing | Attached documents |
| CAT-099 | Employer representation and wage record request | Statement of representation, Records requested | Nothing | Lost work periods, Authorization, Attached documents |
| CAT-100 | Client accident statement questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-101 | Incident fact summary | Confidentiality or work-product label | Nothing | Date, Time, Location, Source status |
| CAT-102 | Insurance coverage and limits request | Disclosure request and its basis | Nothing | Claimant, Requested documents |
| CAT-103 | Policy document and endorsement request | Policy request text | Nothing | Policy period, Requested endorsements |
| CAT-104 | Claim acknowledgment follow-up | Follow-up text | Nothing | Representation letter, Delivery, Recipient, Attached documents |
| CAT-105 | Police or incident report request | Records request text | Nothing | Authorization, Attached documents |
| CAT-106 | Emergency dispatch record request | Records request text, Retention request | Nothing | Recording types, Scope |
| CAT-107 | Crash scene and camera preservation demand | Preservation demand, Consequences of losing evidence | Nothing | Custodian, Location, Date and time range, Evidence type |
| CAT-108 | Vehicle inspection and evidence preservation letter | Preservation demand, Inspection terms | Nothing | Vehicle owner or custodian (name), Vehicle, Owner, Location |
| CAT-109 | Electronic vehicle data preservation request | Preservation demand, Download and handling terms | Nothing | Vehicle or data custodian (name), Vehicle identifiers, Custodians, Requested data |
| CAT-110 | Witness contact and statement request | Contact text and disclosure of whom the firm represents | Questions | Witness, Contact method |
| CAT-111 | Photograph and video evidence request | Request text, Handling of originals | Nothing | Client or custodian, Requested media, Upload route |
| CAT-114 | Itemized medical bill request | Billing records request text | Nothing | Account, Billing detail, Attached documents |
| CAT-115 | Imaging and diagnostic study request | Imaging request text | Nothing | Facility, Study dates, Report and image formats, Attached documents |
| CAT-117 | Overdue medical request reminder | Reminder text, Next steps if records are not sent | Nothing | Request, Authorization, Fees, Outstanding items |
| CAT-118 | Medical request rejection response | Nothing | Answer to the rejection | Provider response, Defect, Attachments |
| CAT-119 | Medical retrieval vendor assignment letter | Scope and confidentiality terms | Nothing | Retrieval vendor (name), Authorizations, Dates, Selected records, Delivery, Attached documents |
| CAT-120 | Medical chronology vendor instruction letter | Scope and confidentiality terms | Nothing | Recipient, Approved source files, Issues, Format, Due date |
| CAT-121 | Medical bill review instruction letter | Scope and confidentiality terms | Nothing | Bill reviewer (name), Bills, Payments, Adjustments, Questions, Selected records, Attached documents |
| CAT-122 | Accident reconstruction expert instruction letter | Scope of the assignment, Confidentiality and independence | Nothing | Reconstruction expert (name), Incident evidence, Vehicles, Issues, Deliverables |
| CAT-123 | Medical treatment chronology | Confidentiality or work-product label | Nothing | Diagnoses, Procedures, Source pages |
| CAT-124 | Medical expense summary | Confidentiality or work-product label | Nothing | Charges, Payments, Adjustments, Balances, Source bills |
| CAT-125 | Lost wage verification letter | Request and authorization text | Nothing | Work dates, Restrictions, Authorization, Attached documents |
| CAT-126 | Self employment income loss questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-127 | Future care information request | Request text | Nothing | Prognosis questions, Recommendations, Cost support, Attached documents |
| CAT-128 | Client treatment update questionnaire | Introduction and confidentiality note | Nothing | Nothing |
| CAT-129 | Demand readiness report | Confidentiality or work-product label | Nothing | Evidence checklist, Missing items, Owners, Review status |
| CAT-131 | Settlement demand narrative | Settlement communication label | Liability, Damages analysis | Treatment, Damages, Source records |
| CAT-132 | Demand exhibit index | Index note | Nothing | Exhibit order, Files, Descriptions, Page ranges, Versions |
| CAT-133 | Supplemental demand letter | Effect on the earlier demand | Changes to the demand | Prior demand, New exhibits, Recipient |
| CAT-134 | Demand delivery and follow-up letter | Follow-up text, Next steps | Nothing | Approved demand, Delivery evidence, Recipient, Response status |
| CAT-135 | Offer and counteroffer summary | Confidentiality or work-product label | Nothing | Offer history, Conditions, Authority |
| CAT-136 | Client settlement authority request | Risks and alternatives explained, Client decision text | Attorney's explanation of the offer | Offer, Deductions |
| CAT-137 | Lien and reimbursement claim inquiry | Inquiry text | Nothing | Possible lienholder (name), Payment source, Requested claim documentation |
| CAT-138 | Lien itemization and supporting document request | Request for support text | Nothing | Claimant, Asserted amount, Payment details |
| CAT-139 | Lien reduction proposal | Acceptance text | Grounds for the reduction | Lienholder (name), Asserted and verified amounts, Proposed payoff |
| CAT-141 | Provider balance confirmation request | Request text | Nothing | Account, Payments, Adjustments, Current balance |
| CAT-142 | Settlement release review checklist | Confidentiality or work-product label | Attorney's review of the release | Attached documents |
| CAT-147 | Settlement performance and dismissal instructions | Nothing | Performance and dismissal instructions | Opposing counsel or staff (name), Releases |
| CAT-148 | Wrongful death beneficiary information questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-149 | Wrongful death allocation proposal | Confidentiality or work-product label, Approvals needed | Allocation and its basis | Claimants |

### Bankruptcy (34)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-151 | Bankruptcy client questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-152 | Bankruptcy document request checklist | Request text | Nothing | Periods, Missing financial evidence, Certificates |
| CAT-153 | Debtor identity and household worksheet | Confidentiality or work-product label | Nothing | Dependents, Residence, Household, Source verification |
| CAT-154 | Income and six month calculation worksheet | Confidentiality or work-product label, Calculation method and its source | Nothing | Income sources, Periods, Household, Versioned calculation inputs |
| CAT-155 | Monthly household budget worksheet | Confidentiality or work-product label | Nothing | Recurring expenses, Household, Supporting records |
| CAT-156 | Asset inventory and valuation worksheet | Confidentiality or work-product label | Nothing | Ownership, Description, Value, Valuation source, Liens |
| CAT-157 | Creditor and debt review worksheet | Confidentiality or work-product label | Nothing | Creditor, Addresses, Account, Amount, Classification, Disputes |
| CAT-158 | Creditor mailing matrix | Format required by the district | Nothing | Verified notice names and addresses |
| CAT-159 | Official voluntary petition draft | Official form: edition and source checked | Nothing | Debtor data, Venue facts |
| CAT-160 | Schedule A and B draft | Official form: edition and source checked | Nothing | Real and personal property, Ownership, Values |
| CAT-161 | Schedule C exemption draft | Official form: edition and source checked | Legal basis for each exemption | Assets, Claimed exemptions, Amounts |
| CAT-162 | Schedule D secured claims draft | Official form: edition and source checked | Nothing | Collateral, Lien amounts, Ownership, Claim status |
| CAT-163 | Schedule E and F claims draft | Official form: edition and source checked | Nothing | Priority and nonpriority claims, Amounts, Status |
| CAT-164 | Schedule G contracts and leases draft | Official form: edition and source checked | Nothing | Counterparties, Agreements, Property, Proposed treatment |
| CAT-165 | Schedule H codebtors draft | Official form: edition and source checked | Nothing | Codebtors, Related creditors, Addresses, Debt references |
| CAT-166 | Schedule I income draft | Official form: edition and source checked | Nothing | Employment, Deductions, Other receipts |
| CAT-167 | Schedule J expenses draft | Official form: edition and source checked | Nothing | Dependents, Monthly expenses, Changes, Supporting records |
| CAT-168 | Statement of financial affairs draft | Official form: edition and source checked | Nothing | Income history, Payments, Transfers, Lawsuits, Business facts |
| CAT-169 | Statement of intention draft | Official form: edition and source checked | Nothing | Property, Attorney selected treatment |
| CAT-170 | Means test official form package | Official form: edition and source checked | Nothing | Verified inputs, Current data versions, Calculations |
| CAT-171 | Chapter 13 plan draft | Official form: edition and source checked | Plan terms | Claims, Payments |
| CAT-172 | Chapter 13 feasibility report | Confidentiality or work-product label, Calculation assumptions | Nothing | Budget, Claims, Payment term |
| CAT-173 | Chapter 11 initial case preparation worksheet | Confidentiality or work-product label | Nothing | Entity or debtor, Operations, Selected case subtype |
| CAT-174 | Bankruptcy signature and verification packet | Declaration and signature text | Nothing | Approved forms, Declarants, Versions |
| CAT-175 | Pre filing inconsistency report | Confidentiality or work-product label | Nothing | Questionnaire, Documents, Mapped forms, Missing or conflicting values |
| CAT-176 | Bankruptcy filing package index | Confidentiality or work-product label | Nothing | Form versions, Attachments, Matrix, Certificates, Required items |
| CAT-177 | Emergency filing completion checklist | Confidentiality or work-product label, Deadlines confirmed by the attorney | Nothing | Initial package, Outstanding documents, Owners |
| CAT-178 | Amended bankruptcy schedule packet | Official form: edition and source checked, Notice of amendment text, Declaration and signature text | Nothing | Changed records, Affected schedules, Attached documents |
| CAT-179 | Meeting of creditors preparation letter | Preparation and conduct instructions | Nothing | Records, Attached documents |
| CAT-181 | Trustee deficiency response letter | Nothing | Explanation | Requested corrections, Evidence, Revised documents |
| CAT-182 | Reaffirmation review memorandum | Confidentiality or work-product label | Attorney's analysis | Debt, Collateral, Budget, Terms |
| CAT-183 | Claim objection preparation packet | Certificate of service | Grounds, Relief and notice | Claim record, Evidence |
| CAT-184 | Discharge and case outcome letter | Instructions to the client | Meaning of the order | Order, Affected matters, Remaining obligations |
| CAT-185 | Bankruptcy closure and outstanding obligation report | Confidentiality or work-product label | Nothing | Orders, Plan duties, Final documents, Archive |

### Immigration (34)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-186 | Immigration case intake questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-187 | Petitioner information questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-188 | Beneficiary history questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-189 | Sponsor financial questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-190 | Employer immigration questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Employer |
| CAT-191 | Immigration document request checklist | Request text | Nothing | Form package, Evidence categories, Missing items |
| CAT-192 | Immigration identity and relationship summary | Confidentiality or work-product label | Nothing | Names, Aliases, Family links, Identity documents, Sources |
| CAT-193 | Address employment and travel history worksheet | Confidentiality or work-product label | Nothing | Date ranges, Gaps, Overlaps, Travel, Status, Sources |
| CAT-194 | Official Form G 28 draft | Official form: edition and source checked | Nothing | Authorized scope |
| CAT-195 | Official Form I 130 draft | Official form: edition and source checked | Nothing | Petitioner, Relationship, History |
| CAT-196 | Official Form I 130A draft | Official form: edition and source checked | Nothing | Beneficiary details, Histories, Interpreter |
| CAT-197 | Official Form I 485 draft | Official form: edition and source checked | Reviewed answers | Applicant, Eligibility path, History |
| CAT-198 | Official Form I 765 draft | Official form: edition and source checked | Nothing | Applicant, Status, History |
| CAT-199 | Official Form I 131 draft | Official form: edition and source checked | Nothing | Applicant, Requested document, Travel facts |
| CAT-200 | Official Form I 864 draft | Official form: edition and source checked | Nothing | Sponsor, Household, Income, Assets, Reviewed calculations |
| CAT-201 | Official Form I 864A draft | Official form: edition and source checked, Obligations explained | Nothing | Household member, Sponsor, Income |
| CAT-202 | Official Form I 129 draft | Official form: edition and source checked | Nothing | Petitioner, Employment, Supplement |
| CAT-203 | Official Form I 140 draft | Official form: edition and source checked | Nothing | Petitioner or self petitioner, Qualifications, Evidence |
| CAT-204 | Official Form I 539 draft | Official form: edition and source checked | Nothing | Applicants, Status, Request, History, Supporting documents |
| CAT-205 | Official Form I 751 draft | Official form: edition and source checked | Nothing | Petitioners, Conditional status, Filing basis, Evidence |
| CAT-206 | Official Form N 400 draft | Official form: edition and source checked | Reviewed answers | Applicant, Eligibility inputs, History |
| CAT-207 | Official Form I 589 draft | Official form: edition and source checked | Reviewed narrative | Applicant, Dependents, History |
| CAT-208 | Official Form I 918 draft | Official form: edition and source checked | Nothing | Applicant, Qualifying facts, Certifications, Evidence |
| CAT-209 | Official Form I 360 draft | Official form: edition and source checked | Nothing | Petitioner, Required evidence |
| CAT-210 | Official Form I 601 draft | Official form: edition and source checked | Grounds and hardship statement | Applicant, Qualifying relationships, Evidence |
| CAT-211 | Consular application preparation worksheet | Confidentiality or work-product label | Reviewed answers | Applicants, Travel, Family, Employment |
| CAT-212 | Immigration filing cover letter | Cover letter text | Basis for the filing | Recipient, Forms, Fees, Evidence list, Attached documents |
| CAT-213 | Immigration exhibit index | Index note | Nothing | Exhibit order, Descriptions, Files, Versions |
| CAT-214 | Translation certification packet | Translator certification text | Nothing | Translator, Source document, Language, Translated version, Attached documents |
| CAT-215 | Client declaration draft | Declaration and signature text, Interpreter statement | Statement of facts | Chronology, Sources, Interpreter needs |
| CAT-216 | Immigration missing information report | Confidentiality or work-product label | Nothing | Missing answers, Conflicts, Documents, Stale forms |
| CAT-217 | Request for evidence response packet | Nothing | Response to each request | Issuing office (name), Notice requests, Approved evidence, Index |
| CAT-218 | Interview preparation letter and checklist | Preparation and conduct instructions | Nothing | Participant, Location, Date, Case issues, Documents |
| CAT-219 | Immigration expiration and renewal notice | Consequence of not renewing | Next steps | Document type, Validity, Case status |

### Probate and trust administration (25)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-221 | Estate and trust administration intake questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-222 | Heir and beneficiary information questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Heir or beneficiary |
| CAT-223 | Estate document request letter | Request text, Handling of original documents | Nothing | Person holding the documents (name), Will, Trust, Death records, Debts, Tax information |
| CAT-224 | Probate opening petition or application | Declaration and signature text, Notice text | Statement of facts and venue, Relief requested | Instruments, Attached documents |
| CAT-225 | Fiduciary appointment acceptance packet | Acceptance and duties text | Nothing | Proceeding |
| CAT-226 | Proposed fiduciary appointment order | Text required by the court | Findings, Authority granted | Petition |
| CAT-227 | Appointment notice packet | Notice text, Certificate of service | Nothing | Recipients, Appointment, Proceeding |
| CAT-228 | Creditor notice packet | Notice text and dates, Publication and delivery instructions | Nothing | Recipients |
| CAT-229 | Asset and liability inventory | Declaration and signature text | Nothing | Property, Ownership, Valuation dates, Debts, Supporting documents |
| CAT-230 | Asset valuation request letter | Scope of the valuation | Nothing | Appraiser, Property, Valuation date |
| CAT-231 | Bank and custodian authority letter | Statement of authority, Records and actions requested | Nothing | Bank or custodian (name), Institution, Account, Requested records, Attached documents |
| CAT-232 | Estate property sale approval packet | Consent text | Terms of the sale | Interested persons (name), Property, Authority, Valuation |
| CAT-233 | Creditor claim review worksheet | Confidentiality or work-product label | Attorney's decision | Creditor, Amount, Basis, Evidence, Status |
| CAT-234 | Claim allowance or objection notice | Procedure and dates | Decision and its basis | Recipient, Claim |
| CAT-235 | Beneficiary accounting report | Accounting statement text | Nothing | Beneficiaries, Receipts, Disbursements, Liabilities, Allocations |
| CAT-236 | Proposed interim distribution schedule | Confidentiality or work-product label | Conditions and approvals | Entitlements, Available funds, Reserves, Disputes |
| CAT-237 | Beneficiary receipt and release | Receipt text, Conditions | Release | Recipient, Amount or property |
| CAT-238 | Final distribution and reserve schedule | Reserve text | Allocation basis | Expenses, Entitlements, Holdbacks |
| CAT-239 | Final accounting and closing petition | Declaration and signature text | Statement of the administration, Relief requested | Transactions, Distributions, Remaining duties, Attached documents |
| CAT-240 | Trustee acceptance and administration notice | Acceptance text, Notice to beneficiaries | Nothing | Trust instrument, Trustee, Authority |
| CAT-241 | Trust asset funding and title checklist | Confidentiality or work-product label | Nothing | Current title, Intended ownership, Transfer evidence |
| CAT-242 | Trust distribution request and determination | Confidentiality or work-product label | Trust provisions applied, Trustee's decision | Beneficiary, Needs, Evidence |
| CAT-243 | Petition for trust instructions | Declaration and signature text | Trust terms and issue, Directions requested | Evidence |
| CAT-244 | Probate or trust settlement agreement | General contract terms, Agreement and signature text | Terms and allocations, Releases, Performance conditions | Other parties or counsel |
| CAT-245 | Fiduciary discharge and closure letter | End of authority, Duties that remain | Nothing | Fiduciary (name), Final accounting, Distributions |

### Family law (19)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-246 | Family law intake questionnaire | Introduction and confidentiality note, Statement above the signature | Nothing | Nothing |
| CAT-247 | Divorce petition | Declaration and signature text | Jurisdiction and grounds, Statement of facts, Relief requested | Children |
| CAT-248 | Divorce answer and counterpetition | Declaration and signature text, Certificate of service | Responses to the petition, Relief requested | Nothing |
| CAT-249 | Temporary orders motion packet | Proposed order text, Declaration and signature text, Certificate of service | Orders requested, Supporting facts | Declarations, Exhibits |
| CAT-251 | Mandatory financial disclosure index | Disclosure statement text, Certificate of service | Nothing | Other party or counsel, Required categories, Files, Periods, Omissions, Review status |
| CAT-252 | Marital asset and debt schedule | Confidentiality or work-product label | Nothing | Ownership, Values, Valuation dates, Debts, Claimed characterization |
| CAT-253 | Property division proposal | Settlement communication label | Proposal and its basis | Other party or counsel (name), Assets, Debts, Offsets, Disputed assumptions |
| CAT-254 | Parenting plan proposal | Text required by the court | Parenting schedule and exchanges, Decision making and restrictions | Children |
| CAT-255 | Support calculation worksheet | Official form: edition and source checked, Confidentiality or work-product label | Nothing | Income, Parenting inputs, Adjustments |
| CAT-256 | Financial discovery request packet | Definitions and instructions, Certificate of service | Requests | Issues, Assets, Income sources, Recipients |
| CAT-257 | Custody evaluation instruction packet | Confidentiality and permissions | Issues to evaluate | Evaluator, Records, Deliverables |
| CAT-258 | Family mediation statement | Confidentiality label | Positions, Settlement authority | Mediator (name), Issues, Finances, Evidence |
| CAT-259 | Divorce settlement stipulation | Agreement and signature text | Property terms, Support terms, Parenting terms, Fees and performance | Nothing |
| CAT-260 | Findings conclusions and decree draft | Nothing | Findings and conclusions, Decree terms | Related orders |
| CAT-261 | Retirement division instruction letter | Confidentiality and scope | Award to be carried out | Specialist, Plan, Participant, Decree, Required information |
| CAT-262 | Property transfer and compliance instructions | General instructions | Duties and deadlines | Transfers, Refinancing, Responsible parties, Attached documents |
| CAT-263 | Petition to modify decree | Declaration and signature text, Certificate of service | Change in circumstances and facts, Relief requested | Nothing |
| CAT-264 | Motion to enforce family order | Declaration and signature text, Certificate of service | Violations, Remedies requested | Evidence |
| CAT-265 | Family matter closing and compliance letter | End of representation | Continuing duties | Transfers, Payment instructions |

### Criminal defense (15)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-266 | Criminal defense intake questionnaire | Introduction and confidentiality note, Warning not to discuss the case with others | Nothing | Nothing |
| CAT-267 | Notice of appearance and discovery demand | Appearance text, Discovery demand, Certificate of service | Nothing | Case |
| CAT-268 | Release condition review memorandum | Confidentiality or work-product label | Attorney's review | Conditions, Custody, Client concerns, Source order, Attached documents |
| CAT-269 | Motion to modify release conditions | Certificate of service | Grounds, Changes requested | Existing conditions |
| CAT-270 | Missing criminal discovery request | Basis for the request, Next steps | Nothing | Prosecutor (name), Reports, Recordings, Tests, Prior requests, Missing items |
| CAT-271 | Criminal investigation and witness instruction packet | Scope and restrictions, Confidentiality and work-product label | Nothing | Investigator (name), Witnesses, Disputed facts, Evidence |
| CAT-272 | Suppression motion packet | Certificate of service | Facts of the search or statement, Argument and authorities, Relief requested | Evidence, Declarations |
| CAT-273 | Criminal evidentiary motion packet | Certificate of service | Issue and argument, Ruling requested | Evidence, Record |
| CAT-274 | Plea offer comparison and advice memorandum | Confidentiality or work-product label | Exposure and consequences, Attorney's advice | Terms, Attached documents |
| CAT-275 | Client plea decision acknowledgment | Client acknowledgment text | Advice given | Offer version, Decision |
| CAT-276 | Plea and disposition document packet | Official form: edition and source checked, Rights and waiver text | Terms | Nothing |
| CAT-277 | Sentencing memorandum and mitigation index | Certificate of service | Client history and mitigation, Sentence requested | Reports |
| CAT-278 | Restitution review and objection packet | Certificate of service | Objections and basis, Relief requested | Claimed losses, Evidence, Payments |
| CAT-279 | Probation compliance and violation response packet | Certificate of service | Response to the allegations, Action requested | Conditions, Evidence |
| CAT-280 | Criminal outcome and postjudgment instructions | Further review rights | Obligations and dates | Order |

### Appeals (10)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-281 | Appellate intake and jurisdiction review memorandum | Confidentiality or work-product label | Jurisdiction and deadlines | Order, Service and entry events |
| CAT-282 | Notice of appeal or cross appeal | Notice text, Certificate of service | Nothing | Order, Case, Representation, Required attachments |
| CAT-283 | Transcript order and record designation packet | Official form: edition and source checked, Certificate of service | Nothing | Proceedings, Dates, Reporters, Selected record items |
| CAT-284 | Appellate docketing statement | Official form: edition and source checked, Certificate of service | Issues and history | Record |
| CAT-285 | Opening brief and addendum draft | Certificates required by the court, Certificate of service | Statement of issues, Statement of the case, Argument and authorities | Record citations, Exhibits |
| CAT-286 | Appellate response brief draft | Certificates required by the court, Certificate of service | Response to the issues, Argument and authorities | Opening brief, Record |
| CAT-287 | Appellate reply brief draft | Certificates required by the court, Certificate of service | Reply argument | Record references |
| CAT-288 | Oral argument preparation memorandum | Confidentiality or work-product label | Issues and likely questions, Relief to request | Panel information where known, Record |
| CAT-289 | Rehearing or certiorari petition draft | Certificates required by the court, Certificate of service | Grounds, Relief requested | Decision, Preservation, Record |
| CAT-290 | Mandate remand and client outcome instructions | Nothing | Meaning of the decision, Next steps | Decision, Related matter, Remaining actions |

### Landlord tenant (9)

| ID | Document | Sections to write once | Written for each matter | Typed in for each draft |
|---|---|---|---|---|
| CAT-291 | Landlord tenant intake and lease review worksheet | Confidentiality or work-product label | Attorney's lease review | Lease, Possession, Notices, Representation role |
| CAT-292 | Rent and charge ledger statement | Ledger note | Nothing | Charges, Payments, Credits, Deposits, Disputed items, Dates, Attached documents |
| CAT-293 | Attorney selected termination or cure notice | Notice text required by law, Delivery statement | Notice ground and cure terms | Recipients, Lease |
| CAT-294 | Notice service instructions and proof worksheet | Service instructions, Proof of service text | Nothing | Notice version, Recipients, Locations, Method, Service evidence |
| CAT-295 | Eviction complaint and filing packet | Declaration and signature text, Text required by the court | Factual allegations, Relief requested | Lease, Notices, Service |
| CAT-296 | Tenant answer and defense preparation packet | Certificate of service | Responses and defenses, Relief requested | Pleadings, Service, Evidence |
| CAT-297 | Eviction hearing memorandum and exhibit index | Confidentiality or work-product label | Issues and argument | Lease, Notices, Service, Witnesses, Attached documents |
| CAT-298 | Possession and monetary settlement stipulation | Agreement and signature text | Possession and payment terms, Default terms, Releases | Performance dates |
| CAT-299 | Possession enforcement instruction packet | Instructions to the officer | Nothing | Authorized officer (name), Order, Authorized official |
