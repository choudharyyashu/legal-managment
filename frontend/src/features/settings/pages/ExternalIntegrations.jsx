import React, { useState, useEffect } from 'react';
import { 
  Database, 
  Mail, 
  Cloud, 
  RefreshCw, 
  CheckCircle2, 
  AlertTriangle, 
  ShieldCheck, 
  Key, 
  Lock, 
  Eye, 
  EyeOff, 
  ExternalLink, 
  FileText, 
  CreditCard, 
  Check, 
  Trash2, 
  HelpCircle,
  SlidersHorizontal,
  Server,
  MessageSquare,
  Gavel,
  Clock
} from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { integrationService } from '../../../services/integrationService';
import { LawPayTestCharge } from '../components/LawPayTestCharge';
import { matterService } from '../../../services/matterService';

const DEFAULT_INTEGRATIONS = [
  {
    id: 'cosmolex',
    name: 'CosmoLex Accounting Engine',
    category: 'Trust & General Ledger',
    purpose: 'Official general ledger, IOLTA trust bank account sync, and billing journal transfer.',
    icon: Database,
    status: 'Ready to Configure',
    tenant: 'Pending Configuration',
    lastSync: 'Not Synchronized',
    credentials: {
      accountNumber: '',
      apiKey: '',
      environment: 'production',
      autoSyncLedger: true,
      autoSyncInterval: 'hourly',
    },
    fields: [
      { key: 'accountNumber', label: 'CosmoLex Firm Account ID', type: 'text', placeholder: 'e.g. UT-HB-88192', helper: 'Found in CosmoLex Settings > Firm Information > Account #', required: true },
      { key: 'apiKey', label: 'API Partner Secret Key', type: 'password', placeholder: 'cx_live_sec_...', helper: 'Generated under CosmoLex API & Developer Integration menu', required: true },
      { key: 'apiBaseUrl', label: 'CosmoLex Partner API Base URL', type: 'text', placeholder: 'Provided by CosmoLex after Partner API approval', helper: 'Required. Get this and API docs from CosmoLex Partner support.', required: true },
      { key: 'environment', label: 'Target Environment', type: 'select', options: [{ value: 'production', label: 'Production' }, { value: 'sandbox', label: 'Sandbox / Demo' }] },
      { key: 'autoSyncInterval', label: 'Automatic Sync Schedule', type: 'select', options: [{ value: 'realtime', label: 'Real-time (Instant)' }, { value: 'hourly', label: 'Hourly Batch' }, { value: 'daily', label: 'Daily End-of-Day (11:59 PM)' }] },
      { key: 'autoSyncLedger', label: 'Enable Automatic 3-Way Reconciliation Sync', type: 'checkbox', helper: 'Synchronize cleared trust checks and client sub-ledgers automatically' }
    ]
  },
  {
    id: 'm365',
    name: 'Microsoft 365 & Outlook Email',
    category: 'Email & Court Calendar',
    purpose: 'Calendar event synchronization, court hearing notices, and legal mailbox archiving.',
    icon: Mail,
    status: 'Ready to Configure',
    tenant: 'Pending Azure App Registration',
    lastSync: 'Not Synchronized',
    credentials: {
      tenantId: '',
      clientId: '',
      clientSecret: '',
      mailboxEmail: '',
      syncCalendar: true,
      archiveCourtEmails: true,
    },
    fields: [
      { key: 'tenantId', label: 'Azure Active Directory Tenant ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', helper: 'Found in Azure Portal > Microsoft Entra ID > Overview', required: true },
      { key: 'clientId', label: 'Application (Client) ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', helper: 'App Registration Application ID for Heugly & Bludworth', required: true },
      { key: 'clientSecret', label: 'Client Secret Value', type: 'password', placeholder: 'Azure Client Secret', helper: 'App Registrations > Certificates & secrets > New client secret', required: true },
      { key: 'mailboxEmail', label: 'Primary Firm Mailbox / Service Account', type: 'text', placeholder: 'filings@utahslawyers.com', helper: 'Designated legal inbox for court e-filing notices', required: false },
      { key: 'webhookSecret', label: 'Webhook Secret (Optional)', type: 'password', placeholder: 'Random string, min 8 chars', helper: 'Needed only for live new-email notifications (Graph webhook clientState)', required: false },
      { key: 'syncCalendar', label: 'Outbound Court Hearing Calendar Sync (LegalPro -> Outlook)', type: 'checkbox', helper: 'Push court docket appearances and deadlines from LegalPro to attorneys Outlook calendars' },
      { key: 'archiveCourtEmails', label: 'Auto-Archive Inbound Pleadings to Matter Vault', type: 'checkbox', helper: 'Match inbound emails by Matter Docket # and store in Document Vault' }
    ]
  },
  {
    id: 'onedrive',
    name: 'Microsoft OneDrive / SharePoint Legal Vault',
    category: 'Cloud Document Storage',
    purpose: 'Cloud document storage, exhibits, discovery telemetry files, and client records.',
    icon: Cloud,
    status: 'Ready to Configure',
    tenant: 'Pending Storage Vault Link',
    lastSync: 'Not Synchronized',
    credentials: {
      tenantId: '',
      siteUrl: '',
      documentLibrary: 'Matters-Legal-Vault',
      clientId: '',
      clientSecret: '',
      enableVersionSync: true,
    },
    fields: [
      { key: 'tenantId', label: 'Azure AD Directory (Tenant) ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', helper: 'Optional if already configured in Microsoft 365', required: false },
      { key: 'siteUrl', label: 'SharePoint Site Root URL', type: 'text', placeholder: 'https://heuglylaw.sharepoint.com/sites/LegalPractice', helper: 'Only for SharePoint. Leave empty to use personal OneDrive.', required: false },
      { key: 'documentLibrary', label: 'Target Document Library Name', type: 'text', placeholder: 'Legal-Matters-Vault', helper: 'Only for SharePoint document library', required: false },
      { key: 'clientId', label: 'Storage Connector Client ID', type: 'text', placeholder: 'Same Azure Client ID as Microsoft 365 card', helper: 'Optional if Microsoft 365 card is already configured', required: false },
      { key: 'clientSecret', label: 'Connector Client Secret', type: 'password', placeholder: 'Same secret as Microsoft 365 card', helper: 'Optional if Microsoft 365 card is already configured', required: false },
      { key: 'enableVersionSync', label: 'Enforce Filevine-Style Immutable Revision Retention', type: 'checkbox', helper: 'Maintain full history and prevent deletion of prior legal drafts' }
    ]
  },
  {
    id: 'dropbox',
    name: 'Dropbox Legal Discovery Hub',
    category: 'Litigation Discovery',
    purpose: 'Large digital evidence deposit box for opposing counsel transmissions and video depositions.',
    icon: Cloud,
    status: 'Ready to Configure',
    tenant: 'Not Linked',
    lastSync: 'Not Synchronized',
    credentials: {
      appKey: '',
      appSecret: '',
      accessToken: '',
      rootFolder: '/Utah-Litigation-Discovery',
      maxUploadGb: '50',
    },
    fields: [
      { key: 'appKey', label: 'Dropbox App Key', type: 'text', placeholder: 'App Key from Dropbox Developer Console', required: true },
      { key: 'appSecret', label: 'Dropbox App Secret', type: 'password', placeholder: 'App Secret', required: true },
      { key: 'accessToken', label: 'Access Token (Optional)', type: 'password', placeholder: 'Leave empty - use "Authorize OAuth" after saving', helper: 'Not needed. After saving App Key & Secret, click Authorize OAuth on the card.', required: false },
      { key: 'rootFolder', label: 'Discovery Root Folder', type: 'text', placeholder: '/Utah-Litigation-Discovery', helper: 'Root directory for shared opposing counsel discovery folders' }
    ]
  },
  {
    id: 'docusign',
    name: 'DocuSign Legal e-Signature',
    category: 'e-Signatures & Retainers',
    purpose: 'Digital execution of Utah RPC-compliant Retainer Agreements, HIPAA Waivers, and Settlements.',
    icon: FileText,
    status: 'Ready to Configure',
    tenant: 'Pending Integration Key',
    lastSync: 'Not Synchronized',
    credentials: {
      integrationKey: '',
      accountId: '',
      secretKey: '',
      environment: 'demo',
      enforceSignerAuth: true,
    },
    fields: [
      { key: 'integrationKey', label: 'DocuSign Integration Key (Client ID)', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', helper: 'Found in DocuSign eSignature Admin > Integrations > Apps and Keys', required: true },
      { key: 'accountId', label: 'DocuSign API Account ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', helper: 'Your organization account identifier', required: true },
      { key: 'secretKey', label: 'Secret Key / RSA Private Key', type: 'password', placeholder: 'DocuSign Secret Key', helper: 'JWT or Authorization Code secret', required: true },
      { key: 'connectHmacKey', label: 'Connect HMAC Secret Key (Optional)', type: 'password', placeholder: 'DocuSign Connect HMAC Key', helper: 'Used to verify incoming DocuSign Connect webhook events', required: false },
      { key: 'environment', label: 'DocuSign Server Environment', type: 'select', options: [{ value: 'production', label: 'Production (account.docusign.com)' }, { value: 'demo', label: 'Developer Sandbox (account-d.docusign.com)' }] },
      { key: 'enforceSignerAuth', label: 'Require SMS / Access Code Signer Authentication', type: 'checkbox', helper: 'Enforces Utah electronic signature verification standard for client protection' }
    ]
  },
  {
    id: 'lawpay',
    name: 'LawPay Legal Payment Gateway',
    category: 'IOLTA Trust & Card Processing',
    purpose: 'Utah RPC 1.15 compliant credit card retainers with strict Trust vs Operating fee isolation.',
    icon: CreditCard,
    status: 'Ready to Configure',
    tenant: 'Pending Gateway Credentials',
    lastSync: 'Not Synchronized',
    credentials: {
      merchantId: '',
      publicKey: '',
      secretKey: '',
      trustAccountId: '',
      operatingAccountId: '',
      trustAccountRouting: '',
      environment: 'sandbox',
      separateProcessingFees: true,
    },
    fields: [
      { key: 'environment', label: 'Gateway Environment', type: 'select', options: [{ value: 'sandbox', label: 'Sandbox / Test Mode (No Live Charges)' }, { value: 'production', label: 'Production (payments are refused)' }] },
      { key: 'merchantId', label: 'LawPay Merchant ID', type: 'text', placeholder: 'Merchant ID or public key', helper: 'Compared with the merchant that the secret key belongs to', required: true },
      { key: 'publicKey', label: 'Publishable API Key', type: 'text', placeholder: 'm_...', helper: 'LawPay public key, used for the test card', required: true },
      { key: 'secretKey', label: 'Secret API Key', type: 'password', placeholder: 'Test-mode secret key', helper: 'Use only the test-mode key. It is kept on the server', required: true },
      { key: 'trustAccountId', label: 'AffiniPay IOLTA Trust Account ID', type: 'text', placeholder: 'acct_trust_...', helper: 'Dedicated sandbox/live Trust account ID (RPC 1.15)', required: false },
      { key: 'operatingAccountId', label: 'AffiniPay Operating Account ID', type: 'text', placeholder: 'acct_operating_...', helper: 'Dedicated Operating account ID for earned fees', required: false },
      { key: 'trustAccountRouting', label: 'Designated IOLTA Trust Account Label', type: 'text', placeholder: 'Zions Bank Trust #****4491', helper: 'Client retainer deposits label', required: false },
      { key: 'separateProcessingFees', label: 'Strict Fee Isolation (RPC 1.15)', type: 'checkbox', helper: 'Processing fees must NEVER be deducted from trust accounts; charge operating account only' }
    ]
  },
  {
    id: 'twilio',
    name: 'Twilio Legal SMS & Court Reminders',
    category: 'Client Messaging',
    purpose: 'Automated appointment reminders and court appearance notifications via SMS.',
    icon: MessageSquare,
    status: 'Ready to Configure',
    tenant: 'Pending Phone Number Assignment',
    lastSync: 'Not Synchronized',
    credentials: {
      accountSid: '',
      authToken: '',
      phoneNumber: '',
    },
    fields: [
      { key: 'accountSid', label: 'Twilio Account SID', type: 'text', placeholder: 'ACxxxxxxxx...', helper: 'Twilio Console Project Account SID', required: true },
      { key: 'authToken', label: 'Twilio Auth Token', type: 'password', placeholder: 'Auth Token', helper: 'Twilio Console API Secret Auth Token', required: true },
      { key: 'phoneNumber', label: 'Twilio Sender Phone Number', type: 'text', placeholder: '+18015550199', helper: 'Firm SMS phone number configured for two-way messaging', required: true },
    ]
  },
  {
    id: 'judicialink',
    name: 'Judicialink Utah Court e-Filing Bridge',
    category: 'Utah Courts & Pleadings',
    purpose: 'Direct Utah State Courts GreenFiling docket integration and electronic pleading service.',
    icon: Gavel,
    status: 'Ready to Configure',
    tenant: 'Awaiting Utah Bar Credentials',
    lastSync: 'Not Synchronized',
    credentials: {
      firmCode: '',
      apiKey: '',
      stageUrl: '',
      environment: 'stage',
      courtDistrict: 'Third Judicial District',
    },
    fields: [
      { key: 'environment', label: 'Court Gateway Environment', type: 'select', options: [{ value: 'stage', label: 'Utah Courts Stage / Sandbox (No Live Filings)' }, { value: 'production', label: 'Production Utah Courts' }] },
      { key: 'firmCode', label: 'Utah State Bar Firm E-Filing ID', type: 'text', placeholder: 'UT-HB-8819', helper: 'Utah State Courts e-filing firm identifier', required: true },
      { key: 'apiKey', label: 'Judicialink API Gateway Key', type: 'password', placeholder: 'jlink_sec_...', helper: 'Secure API token from Judicialink gateway', required: true },
      { key: 'stageUrl', label: 'Stage / Sandbox Gateway URL', type: 'text', placeholder: 'https://stage.judicialink.example.com/api', helper: 'Official Utah Courts / EFSP sandbox endpoint URL', required: false },
    ]
  },
  {
    id: 'timing',
    name: 'Timing Automatic Billing Telemetry',
    category: 'Time & Activity Capture',
    purpose: 'Automated desktop legal research and document activity capture for suggested billing entries.',
    icon: Clock,
    status: 'Ready to Configure',
    tenant: 'Pending Timing Team ID',
    lastSync: 'Not Synchronized',
    credentials: {
      teamId: '',
      apiToken: '',
    },
    fields: [
      { key: 'teamId', label: 'Timing Team Identifier', type: 'text', placeholder: 'team_...', helper: 'Optional organization identifier from Timing Web', required: false },
      { key: 'apiToken', label: 'Timing Developer API Token', type: 'password', placeholder: 'timing_tok_...', helper: 'Generated under Timing Web integrations', required: true },
    ]
  }
];

const PROVIDER_GUIDES = {
  m365: {
    title: 'Microsoft 365 & Outlook — How to Obtain & Connect Credentials',
    steps: [
      'Sign in to https://portal.azure.com using your firm’s Microsoft 365 Global Administrator or Application Administrator account.',
      'Navigate to Microsoft Entra ID > App registrations > + New registration. Enter a name such as "LegalPro M365 Bridge" and select "Accounts in this organizational directory only (Single tenant)".',
      'Under Redirect URI, choose "Web" and add: http://localhost:5000/api/v1/integrations/oauth/m365/callback (for local dev) and https://<your-backend-domain>/api/v1/integrations/oauth/m365/callback (for production). Click Register.',
      'From the App Overview page, copy the "Application (client) ID" (Client ID) and "Directory (tenant) ID" (Tenant ID).',
      'Go to Certificates & secrets > Client secrets > + New client secret. Copy the secret "Value" immediately (Azure hides it after you leave the page).',
      'Go to API permissions > + Add a permission > Microsoft Graph > Delegated permissions and add: offline_access, User.Read, Mail.Read, Mail.ReadWrite, Calendars.ReadWrite, Files.ReadWrite.All, and Sites.ReadWrite.All. Click "Grant admin consent".',
      '(Optional for real-time new email alerts) Create a random secret string (min 8 chars) for "Webhook Secret" and ensure your backend PUBLIC_BACKEND_URL uses HTTPS.',
      'In LegalPro, click "Add Key & Connect", enter Tenant ID, Client ID, Client Secret, and Mailbox Email, then click Save & Connect. Finally, click "Authorize OAuth" on the card and sign in with Microsoft to activate email & calendar sync.',
    ],
  },
  onedrive: {
    title: 'OneDrive & SharePoint — How to Obtain & Connect Credentials',
    steps: [
      'Personal OneDrive uses the same Microsoft Entra ID OAuth login as Microsoft 365. Complete the Microsoft 365 & Outlook setup first — no separate keys are required for personal OneDrive (/me/drive).',
      'In your Azure App Registration (portal.azure.com > Microsoft Entra ID > App registrations), verify your Redirect URI also includes https://<your-backend-domain>/api/v1/integrations/oauth/onedrive/callback and permissions include Files.ReadWrite.All and Sites.ReadWrite.All.',
      '(Optional — SharePoint only) If storing documents in a SharePoint Online site library, copy your full SharePoint site URL (for example: https://yourfirm.sharepoint.com/sites/LegalPractice) and exact Document Library name (e.g., Documents or Matters-Legal-Vault).',
      'In LegalPro, click "Add Key & Connect" on this card to enter your SharePoint Site URL and Library (or leave them blank for Personal OneDrive), save, and click "Authorize OAuth" if not already connected via Microsoft 365.',
      'Once connected, click "Sync Tools" on the card to push a matter’s documents to OneDrive / SharePoint on demand.',
    ],
  },
  dropbox: {
    title: 'Dropbox Legal Discovery — How to Obtain & Connect Credentials',
    steps: [
      'Sign in to https://www.dropbox.com/developers/apps using your firm’s Dropbox Business administrator account.',
      'Click "Create app", choose "Scoped access", select "Full Dropbox", enter a unique app name (e.g., "LegalPro-Firm-Discovery"), and click Create app.',
      'Open the "Permissions" tab and enable: account_info.read, files.metadata.read, files.content.read, files.content.write, and sharing.write. Click Submit to save permissions.',
      'Open the "Settings" tab, scroll to OAuth 2 > Redirect URIs, and add: http://localhost:5000/api/v1/integrations/oauth/dropbox/callback (local dev) and https://<your-backend-domain>/api/v1/integrations/oauth/dropbox/callback (production).',
      'On the same Settings page, copy the "App key" and reveal + copy the "App secret".',
      'In LegalPro, click "Add Key & Connect", enter App Key, App Secret, and Root Folder (leave Access Token empty), then click Save & Connect.',
      'Click "Authorize OAuth" on the Dropbox card, approve access in the Dropbox popup window, and use "Sync Tools" to upload matter discovery files.',
    ],
  },
  timing: {
    title: 'Timing Time Tracking — How to Obtain & Connect Credentials',
    steps: [
      'Sign in to https://web.timingapp.com using a Timing account on a plan that supports Web API access.',
      'Navigate to Profile / Settings > Integrations (or API Keys) in Timing Web.',
      'Generate a new personal or team API Token and copy it immediately.',
      '(Optional for teams) Copy your Team Identifier from Timing Web team/organization settings.',
      'In LegalPro, click "Add Key & Connect", paste your API Token and Team ID, and click "Test Connection" then "Save & Connect".',
      'Once connected, click "Import Now" on the Timing card (or in Suggested Billing) to pull desktop time entries for attorney review — background auto-sync also imports entries every 15 minutes.',
    ],
  },
  cosmolex: {
    title: 'CosmoLex Accounting — Partner API Requirements & Setup',
    steps: [
      'CosmoLex does not provide self-service public API keys. Your firm must request Partner API access and written approval directly from CosmoLex Support / Partner Relations.',
      'Contact CosmoLex Support and request: (1) Official CosmoLex Partner API documentation/OpenAPI spec, (2) Your authorized Partner API Base URL, (3) Partner API Secret Key, and (4) Firm Account ID.',
      'You can also locate your Firm Account ID inside CosmoLex under Settings > Firm Information.',
      'Once approved credentials and Base URL are received, click "Add Key & Connect" in LegalPro, enter Firm Account ID, API Partner Secret Key, and Partner API Base URL, then click "Test Connection" and Save.',
      'Note: Until official Partner API credentials and Base URL are configured, CosmoLex remains marked Blocked and no unverified API calls are sent. LegalPro strictly preserves CosmoLex as the authoritative financial System of Record.',
    ],
  },
  docusign: {
    title: 'DocuSign eSignature — How to Obtain & Connect Credentials',
    steps: [
      'Create or sign in to a DocuSign Developer (Demo/Sandbox) account at https://developers.docusign.com (always test in Demo/Sandbox before Production).',
      'Go to Settings > Integrations > Apps and Keys, then click "Add App and Integration Key" to create an Integration Key (Client ID).',
      'Under Authentication on that app page, choose "Authorization Code Grant", click "+ Add Secret Key", and copy the generated Secret Key.',
      'Under Additional settings > Redirect URIs, add: http://localhost:5000/api/v1/integrations/oauth/docusign/callback and https://<your-backend-domain>/api/v1/integrations/oauth/docusign/callback.',
      'Copy your "API Account ID" displayed at the top of the Apps and Keys page.',
      '(For automated signed-PDF callbacks) Configure DocuSign Connect webhook to POST to https://<your-backend-domain>/api/v1/integrations/webhooks/docusign and copy the HMAC key into LegalPro.',
      'Save credentials in LegalPro (with Environment set to Developer Sandbox), then click "Authorize OAuth" on the card.',
    ],
  },
  lawpay: {
    title: 'LawPay / AffiniPay — How to Obtain & Connect Sandbox Credentials',
    steps: [
      'Request Sandbox/Test credentials from your LawPay / AffiniPay Account Manager or Developer Support (devsupport@8am.com). Never enter a live key, even for a test.',
      'Copy the public key and the test-mode secret key from the Developers page of your LawPay account.',
      'Locate your Merchant ID, IOLTA Trust Account ID, and Operating Account ID under the Accounts section (required to enforce Utah RPC 1.15 Trust vs. Operating separation).',
      'Under Developers > Webhooks, enter https://<your-backend-domain>/api/v1/integrations/webhooks/lawpay as the test URL. LawPay has no webhook secret; each event is checked with LawPay instead.',
      'In LegalPro, keep Gateway Environment set to "Sandbox / Test Mode", enter your credentials, click "Test Connection", and Save.',
    ],
  },
  twilio: {
    title: 'Twilio SMS & Voice — How to Obtain & Connect Credentials',
    steps: [
      'Sign in to https://console.twilio.com with your firm’s Twilio project account.',
      'On the Console home dashboard, copy your "Account SID" (starts with AC...) and click Show to copy your "Auth Token".',
      'Go to Phone Numbers > Manage > Active numbers (or Buy a number) to select an SMS- and Voice-capable phone number in E.164 format (e.g., +18015550199).',
      'Under that phone number’s configuration in Twilio Console, set Messaging webhook (HTTP POST) to https://<your-backend-domain>/api/v1/communications/webhooks/twilio/sms and Voice webhook (HTTP POST) to https://<your-backend-domain>/api/v1/communications/webhooks/twilio/voice.',
      'Optionally set Status Callback URL to https://<your-backend-domain>/api/v1/communications/webhooks/twilio/status for delivery & call duration tracking.',
      'In LegalPro, enter Account SID, Auth Token, and Sender Phone Number, click "Test Connection", and Save.',
    ],
  },
  judicialink: {
    title: 'JudiciaLink Utah e-Filing — Stage Onboarding Requirements',
    steps: [
      'Utah Courts e-filing (EFSP / GreenFiling / JudiciaLink) is not self-service and requires formal firm onboarding with a certified Utah Electronic Filing Service Provider.',
      'Obtain your Firm E-Filing Code, EFSP Stage API Key, and Stage/Sandbox Gateway URL directly from your certified EFSP contact.',
      'In LegalPro, keep Environment set to "Utah Courts Stage / Sandbox" (production court filings are blocked by policy) and save your stage credentials once issued.',
    ],
  },
};

export function ExternalIntegrations() {
  const { addToast } = useToast();

  const [integrations, setIntegrations] = useState(DEFAULT_INTEGRATIONS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [selectedIntegration, setSelectedIntegration] = useState(null);
  const [modalForm, setModalForm] = useState({});
  const [showSecrets, setShowSecrets] = useState({});
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [showOptionalGateways, setShowOptionalGateways] = useState(false);
  const [guideIntegrationId, setGuideIntegrationId] = useState(null);
  const [syncToolsId, setSyncToolsId] = useState(null);
  const [syncMatters, setSyncMatters] = useState([]);
  const [syncMatterId, setSyncMatterId] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncResult, setSyncResult] = useState(null);

  const openSyncTools = async (providerId) => {
    setSyncToolsId(providerId);
    setSyncResult(null);
    if (['dropbox', 'onedrive', 'cosmolex'].includes(providerId) && syncMatters.length === 0) {
      try {
        const { matters } = await matterService.getMatters({ limit: 200 });
        setSyncMatters(matters || []);
      } catch (_) {
        setSyncMatters([]);
      }
    }
  };

  const runSyncAction = async (label, fn, needsMatter = false) => {
    if (needsMatter && !syncMatterId) {
      addToast('Please select a matter first.', 'warning');
      return;
    }
    setSyncBusy(true);
    setSyncResult(null);
    try {
      const res = await fn();
      setSyncResult({ ok: true, label, data: res });
      addToast(`${label} complete.`, 'success');
      await loadStatuses();
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || `${label} failed.`;
      setSyncResult({ ok: false, label, message: msg });
      addToast(msg, 'error');
    } finally {
      setSyncBusy(false);
    }
  };

  // Load authoritative server-side integration status
  const loadStatuses = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const serverList = await integrationService.getStatuses();
      if (Array.isArray(serverList) && serverList.length > 0) {
        setIntegrations((prev) =>
          prev.map((item) => {
            const serverItem = serverList.find((s) => s.id === item.id);
            if (serverItem) {
              const mappedStatus =
                serverItem.uiStatus ||
                (serverItem.status === 'CONNECTED'
                  ? 'Connected'
                  : serverItem.status === 'CONFIGURED'
                  ? 'Configured'
                  : serverItem.status === 'AWAITING_CREDENTIALS'
                  ? 'Authorization Required'
                  : serverItem.status === 'TOKEN_EXPIRED'
                  ? 'Expired'
                  : serverItem.status === 'BLOCKED'
                  ? 'Blocked'
                  : serverItem.status === 'ERROR'
                  ? 'Error'
                  : 'Not Configured');
              return {
                ...item,
                status: mappedStatus,
                statusCode: serverItem.status,
                statusLabel: serverItem.statusLabel,
                tenant: serverItem.tenant,
                lastSync: serverItem.lastSync,
                hasCredentials: serverItem.hasCredentials,
                requiresOAuth: Boolean(serverItem.requiresOAuth),
                oauthConnected: Boolean(serverItem.oauthConnected),
                savedConfig: serverItem.savedConfig || {},
                configuredSecrets: Array.isArray(serverItem.configuredSecrets) ? serverItem.configuredSecrets : [],
              };
            }
            return item;
          })
        );
      }
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Could not load integration statuses from the backend API. Shown connection states may be incomplete.';
      setLoadError(msg);
      console.warn('Could not load integrations status from backend:', err?.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // F05: Purge legacy client-side localStorage credentials on mount
    try {
      localStorage.removeItem('hb_external_integrations_config_v2');
      localStorage.removeItem('hb_external_integrations_config');
    } catch (_) {}
    try {
      const qs = new URLSearchParams(window.location.search);
      const oauthResult = qs.get('oauth');
      if (oauthResult) {
        const prov = qs.get('provider') || 'provider';
        if (oauthResult === 'success') {
          addToast(`${prov} authorized successfully. Connection is now active.`, 'success');
        } else {
          addToast(`${prov} authorization failed: ${qs.get('message') || 'Unknown error'}`, 'error');
        }
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch (_) {}
    loadStatuses();
  }, []);

  const handleStartOAuth = async (providerId) => {
    try {
      const res = await integrationService.startOAuth(providerId);
      if (res?.authUrl) {
        window.open(res.authUrl, '_blank', 'noopener,noreferrer');
        addToast('Authorization window opened. Complete provider sign-in to finish connecting.', 'info');
      } else {
        addToast('OAuth URL could not be generated. Verify client credentials first.', 'warning');
      }
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'OAuth start failed.', 'error');
    }
  };

  const handleImportTiming = async () => {
    try {
      const res = await integrationService.importTimingActivities({ daysBack: 7 });
      addToast(`Timing import complete: ${res?.imported ?? 0} new activity entries staged.`, 'success');
      await loadStatuses();
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Timing import failed.', 'error');
    }
  };

  // Open modal for specific integration
  const handleOpenConfig = (item) => {
    setSelectedIntegration(item);
    const sc = item.savedConfig || {};
    setModalForm({
      ...item.credentials,
      ...sc,
      ...(sc.firmId !== undefined && sc.accountNumber === undefined ? { accountNumber: sc.firmId } : {}),
      ...(sc.env !== undefined && sc.environment === undefined ? { environment: sc.env } : {}),
      ...(sc.phone !== undefined && sc.phoneNumber === undefined ? { phoneNumber: sc.phone } : {}),
    });
    setShowSecrets({});
    setTestResult(null);
  };

  const handleCloseModal = () => {
    setSelectedIntegration(null);
    setModalForm({});
    setTestResult(null);
  };

  const handleFieldChange = (key, value) => {
    setModalForm(prev => ({
      ...prev,
      [key]: value
    }));
    setTestResult(null);
  };

  const toggleSecretVisibility = (key) => {
    setShowSecrets(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  // Test Handshake via Backend Verification
  const handleTestConnection = async () => {
    if (!selectedIntegration) return;

    // Check required fields (allow leaving already-saved server secrets blank)
    const missing = selectedIntegration.fields
      .filter(
        (f) =>
          f.required &&
          !(selectedIntegration.configuredSecrets?.includes(f.key) && f.type === 'password') &&
          !modalForm[f.key]?.trim()
      )
      .map(f => f.label);

    if (missing.length > 0) {
      setTestResult({
        success: false,
        message: `Missing required credentials: ${missing.join(', ')}`
      });
      addToast('Please fill in all required API credentials.', 'warning');
      return;
    }

    setIsTesting(true);
    setTestResult(null);

    try {
      const res = await integrationService.testConnection(selectedIntegration.id, modalForm);
      setTestResult(res);
      const isVerifiedConnection = Boolean(
        res?.success && res?.details?.verified === true && res?.status === 'CONNECTED'
      );
      if (isVerifiedConnection) {
        addToast(`${selectedIntegration.name} connection verified!`, 'success');
      } else if (res?.success) {
        addToast(
          res?.message || `${selectedIntegration.name} credentials accepted, pending full OAuth / upstream verification.`,
          'info'
        );
      } else {
        addToast(res?.message || 'Server reports integration connection is not active.', 'warning');
      }
    } catch (err) {
      setTestResult({
        success: false,
        message: err?.response?.data?.message || err?.message || 'Connection test failed at backend gateway.'
      });
      addToast('Connection test failed. Check server logs.', 'error');
    } finally {
      setIsTesting(false);
    }
  };

  // Save Credentials (Secure Server-Side Persistence & Live Handshake)
  const [isSaving, setIsSaving] = useState(false);
  const handleSaveConfig = async (e) => {
    e?.preventDefault();
    if (!selectedIntegration) return;

    // Validate required fields (preserve existing stored password/secret fields when editing non-secret settings)
    const missing = selectedIntegration.fields
      .filter(
        (f) =>
          f.required &&
          !(selectedIntegration.hasCredentials && f.type === 'password') &&
          !modalForm[f.key]?.trim()
      )
      .map(f => f.label);

    if (missing.length > 0) {
      addToast(`Required: ${missing[0]} cannot be empty.`, 'error');
      return;
    }

    setIsSaving(true);
    try {
      // 1. Save credentials to secure server storage
      const saveRes = await integrationService.saveConfig(selectedIntegration.id, modalForm);
      
      // 2. Perform live connection test
      const testRes = await integrationService.testConnection(selectedIntegration.id, modalForm);
      setTestResult(testRes);

      const isVerifiedConnection = Boolean(
        testRes?.success && testRes?.details?.verified === true && testRes?.status === 'CONNECTED'
      );

      if (isVerifiedConnection) {
        addToast(`${selectedIntegration.name} configuration saved & verified! Connection active.`, 'success');
      } else if (testRes?.success) {
        addToast(
          testRes?.message ||
            saveRes?.message ||
            `${selectedIntegration.name} credentials saved. Complete OAuth or live verification before syncing.`,
          'info'
        );
      } else {
        addToast(
          testRes?.message ||
            saveRes?.message ||
            `${selectedIntegration.name} configuration saved, but live connection is not verified.`,
          'warning'
        );
      }

      await loadStatuses();
      if (isVerifiedConnection || testRes?.status === 'AWAITING_CREDENTIALS' || testRes?.status === 'CONFIGURED') {
        handleCloseModal();
      }
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to save integration configuration.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Disconnect & Clear
  const handleDisconnect = async (id) => {
    try {
      await integrationService.disconnect(id);
      addToast('Integration disconnected and credentials cleared from backend session.', 'info');
      await loadStatuses();
      if (selectedIntegration?.id === id) {
        handleCloseModal();
      }
    } catch (err) {
      addToast(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to disconnect integration on the backend server.',
        'error'
      );
      await loadStatuses();
    }
  };

  const PRIMARY_INTEGRATION_IDS = ['m365', 'onedrive', 'dropbox', 'timing', 'cosmolex'];
  const primaryIntegrations = PRIMARY_INTEGRATION_IDS
    .map(id => integrations.find(i => i.id === id))
    .filter(Boolean);
  const optionalIntegrations = integrations.filter(i => !PRIMARY_INTEGRATION_IDS.includes(i.id));

  const connectedCount = primaryIntegrations.filter(i => i.status === 'Connected').length;
  const configuredCount = primaryIntegrations.filter(i => i.status === 'Configured' || i.status === 'Authorization Required').length;

  const renderIntegrationCard = (item) => {
    const Icon = item.icon;
    const isConnected = item.status === 'Connected';

    return (
      <div
        key={item.id}
        className={`bg-white rounded-lg border transition-all duration-150 flex flex-col justify-between shadow-subtle ${
          isConnected ? 'border-[#287A55]/40 ring-1 ring-[#287A55]/20' : 'border-[#D9D6CF]'
        }`}
      >
              <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${
                      isConnected ? 'bg-[#287A55] text-white' : 'bg-[#06244B] text-white'
                    }`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#A4432B]">
                        {item.category}
                      </span>
                      <h3 className="font-serif font-bold text-sm text-[#06244B] leading-tight mt-0.5">
                        {item.name}
                      </h3>
                    </div>
                  </div>
                </div>

                <div className="bg-[#F5F0E5]/40 px-3 py-2 rounded border border-[#D9D6CF]/50 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#667085] text-[11px]">Status:</span>
                    <StatusBadge status={item.status} />
                  </div>
                  <div className="flex items-center justify-between mt-1 pt-1 border-t border-[#D9D6CF]/40">
                    <span className="text-[#667085] text-[11px]">Connection:</span>
                    <span className="font-mono text-[11px] font-medium text-[#06244B] truncate max-w-[140px]">
                      {item.tenant}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-[#202A35] leading-relaxed">
                  {item.purpose}
                </p>
              </div>

              <div className="p-4 bg-[#F5F0E5]/20 border-t border-[#D9D6CF]/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#667085] text-[11px]">
                  Last Synced: <strong className="text-[#202A35]">{item.lastSync}</strong>
                </span>

                <div className="flex items-center gap-2">
                  {item.status === 'Connected' && ['m365', 'onedrive', 'dropbox', 'cosmolex'].includes(item.id) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openSyncTools(item.id)}
                    >
                      Sync Tools
                    </Button>
                  )}
                  {PROVIDER_GUIDES[item.id] && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setGuideIntegrationId(item.id)}
                    >
                      How to get keys
                    </Button>
                  )}
                  {item.requiresOAuth && item.hasCredentials && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleStartOAuth(item.id)}
                    >
                      {item.oauthConnected ? 'Reconnect OAuth' : 'Authorize OAuth'}
                    </Button>
                  )}
                  {item.id === 'timing' && item.hasCredentials && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleImportTiming}
                    >
                      Import Now
                    </Button>
                  )}
                  {isConnected ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenConfig(item)}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 mr-1 text-[#06244B]" />
                        Configure
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleOpenConfig(item)}
                    >
                      <Key className="w-3.5 h-3.5 mr-1" />
                      Add Key &amp; Connect
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Third-Party Integrations &amp; Cloud Bridges"
        subtitle="Manage your 5 core firm integrations: Outlook / Microsoft 365, OneDrive / SharePoint, Dropbox, Timing, and CosmoLex."
        breadcrumbs={[{ label: 'Reports & Settings', to: '/settings/users' }, { label: 'Integrations' }]}
      />

      {/* Status Bar */}
      <div className="p-4 bg-white border border-[#D9D6CF] rounded-lg shadow-subtle flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-[#06244B]/10 flex items-center justify-center flex-shrink-0">
            <Key className="w-5 h-5 text-[#06244B]" />
          </div>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#06244B] flex items-center gap-2">
              <span>Production Credential Vault &amp; Live Bridges</span>
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#287A55]/10 text-[#287A55]">
                {connectedCount} Connected, {configuredCount} Pending Auth of {primaryIntegrations.length} Core Integrations
              </span>
            </h4>
            <p className="text-xs text-[#667085] mt-0.5">
              Configure your 5 primary firm integrations below. Optional gateways (DocuSign, LawPay, Twilio, JudiciaLink) are collapsed below.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <ShieldCheck className="w-4 h-4 text-[#287A55]" />
          <span className="text-[#202A35] font-semibold">AES-256-GCM Encrypted Server Vault</span>
        </div>
      </div>

      {/* Status Loading Error Banner */}
      {loadError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-3 text-xs text-red-800">
          <span>
            <strong>Integration status error:</strong> {loadError}
          </span>
          <Button size="sm" variant="outline" onClick={loadStatuses}>
            Retry
          </Button>
        </div>
      )}

      {/* Primary 5 Firm Integrations */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {primaryIntegrations.map(renderIntegrationCard)}
      </div>

      {/* Collapsible Optional Gateways */}
      {optionalIntegrations.length > 0 && (
        <div className="pt-2 border-t border-[#D9D6CF]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#06244B]">
                Additional Optional Gateways ({optionalIntegrations.length})
              </h3>
              <p className="text-xs text-[#667085]">
                DocuSign e-Signature, LawPay IOLTA Gateway, Twilio SMS/Voice, and JudiciaLink Utah Court e-Filing.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowOptionalGateways(prev => !prev)}
            >
              {showOptionalGateways ? 'Hide Optional Gateways' : `Show Optional Gateways (${optionalIntegrations.length})`}
            </Button>
          </div>

          {showOptionalGateways && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {optionalIntegrations.map(renderIntegrationCard)}
            </div>
          )}
        </div>
      )}

      {/* Sync Tools Modal */}
      {syncToolsId && (
        <Modal
          isOpen={!!syncToolsId}
          onClose={() => setSyncToolsId(null)}
          maxWidth="max-w-xl"
          title={`Sync Tools — ${integrations.find((i) => i.id === syncToolsId)?.name || syncToolsId}`}
          subtitle="Run manual synchronization tasks below. Automated background sync also runs every 15 minutes for connected integrations."
          footer={
            <div className="flex justify-end w-full">
              <Button variant="outline" onClick={() => setSyncToolsId(null)}>Close</Button>
            </div>
          }
        >
          <div className="space-y-4 py-2 text-sm">
            {['dropbox', 'onedrive', 'cosmolex'].includes(syncToolsId) && (
              <div>
                <label className="block text-xs font-semibold text-[#06244B] mb-1">Select a Matter</label>
                <select
                  className="w-full border border-[#D9D6CF] rounded px-2 py-2 text-sm"
                  value={syncMatterId}
                  onChange={(e) => setSyncMatterId(e.target.value)}
                >
                  <option value="">-- Matter --</option>
                  {syncMatters.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.matterNumber} - {m.title || m.name || ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {syncToolsId === 'm365' && (
                <>
                  <Button size="sm" variant="primary" disabled={syncBusy} onClick={() => runSyncAction('Outlook inbox sync', () => integrationService.syncM365Emails({ top: 25 }))}>
                    Sync Outlook Inbox Now
                  </Button>
                  <Button size="sm" variant="outline" disabled={syncBusy} onClick={() => runSyncAction('Calendar sync', () => integrationService.syncUpcomingCalendar())}>
                    Sync Court Calendar to Outlook
                  </Button>
                  <Button size="sm" variant="outline" disabled={syncBusy} onClick={() => runSyncAction('Live notifications setup', () => integrationService.enableLiveNotifications())}>
                    Enable Live Email Notifications
                  </Button>
                </>
              )}
              {syncToolsId === 'dropbox' && (
                <Button size="sm" variant="primary" disabled={syncBusy} onClick={() => runSyncAction('Dropbox document sync', () => integrationService.syncMatterDocuments('dropbox', syncMatterId), true)}>
                  Upload Matter Documents to Dropbox
                </Button>
              )}
              {syncToolsId === 'onedrive' && (
                <Button size="sm" variant="primary" disabled={syncBusy} onClick={() => runSyncAction('OneDrive document sync', () => integrationService.syncMatterDocuments('onedrive', syncMatterId), true)}>
                  Upload Matter Documents to OneDrive / SharePoint
                </Button>
              )}
              {syncToolsId === 'cosmolex' && (
                <>
                  <Button size="sm" variant="primary" disabled={syncBusy} onClick={() => runSyncAction('CosmoLex matter sync', () => integrationService.syncCosmolexMatter(syncMatterId), true)}>
                    Sync Matter to CosmoLex
                  </Button>
                  <Button size="sm" variant="outline" disabled={syncBusy} onClick={() => runSyncAction('CosmoLex reconcile', () => integrationService.reconcileCosmolexMatter(syncMatterId), true)}>
                    Reconcile Ledger (CosmoLex = Source of Truth)
                  </Button>
                </>
              )}
            </div>

            {syncBusy && <p className="text-xs text-[#667085]">Synchronization in progress...</p>}
            {syncResult && (
              <div className={`p-3 rounded border text-xs ${syncResult.ok ? 'bg-[#287A55]/10 border-[#287A55]/30 text-[#287A55]' : 'bg-[#B42318]/10 border-[#B42318]/30 text-[#B42318]'}`}>
                <strong className="block mb-1">{syncResult.label}: {syncResult.ok ? 'Done' : 'Failed'}</strong>
                <pre className="whitespace-pre-wrap break-words font-mono text-[11px]">
                  {syncResult.ok ? JSON.stringify(syncResult.data, null, 2) : syncResult.message}
                </pre>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Credential Guide Modal */}
      {guideIntegrationId && PROVIDER_GUIDES[guideIntegrationId] && (
        <Modal
          isOpen={!!guideIntegrationId}
          onClose={() => setGuideIntegrationId(null)}
          maxWidth="max-w-2xl"
          title={PROVIDER_GUIDES[guideIntegrationId].title}
          subtitle="Follow these step-by-step instructions to obtain and connect your provider credentials securely. Never share secret keys over chat or email."
          footer={
            <div className="flex justify-end w-full">
              <Button variant="primary" onClick={() => setGuideIntegrationId(null)}>
                Close Guide
              </Button>
            </div>
          }
        >
          <ol className="list-decimal pl-5 space-y-2.5 text-sm text-[#202A35] py-2">
            {PROVIDER_GUIDES[guideIntegrationId].steps.map((step, idx) => (
              <li key={idx} className="leading-relaxed">{step}</li>
            ))}
          </ol>
        </Modal>
      )}

      {/* Configuration & Key Entry Modal */}
      {selectedIntegration && (
        <Modal
          isOpen={!!selectedIntegration}
          onClose={handleCloseModal}
          maxWidth="max-w-2xl"
          title={`Configure ${selectedIntegration.name}`}
          subtitle={`Set up your live API credentials and synchronization settings for ${selectedIntegration.category}.`}
          footer={
            <div className="flex items-center justify-between w-full">
              <div>
                {(selectedIntegration.hasCredentials ||
                  ['Connected', 'Configured', 'Authorization Required', 'Expired', 'Error', 'CONFIGURED', 'CONNECTED'].includes(selectedIntegration.status)) && (
                  <Button
                    type="button"
                    variant="outline"
                    className="text-[#B42318] border-[#B42318]/30 hover:bg-[#B42318]/10"
                    onClick={() => handleDisconnect(selectedIntegration.id)}
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                    Disconnect &amp; Clear Keys
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTestConnection}
                  disabled={isTesting}
                >
                  <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isTesting ? 'animate-spin' : ''}`} />
                  {isTesting ? 'Testing Handshake...' : 'Test Connection'}
                </Button>

                <Button
                  type="button"
                  variant="primary"
                  onClick={handleSaveConfig}
                  disabled={isSaving || isTesting}
                >
                  <Check className="w-4 h-4 mr-1.5" />
                  {isSaving ? 'Saving & Verifying...' : 'Save & Connect'}
                </Button>
              </div>
            </div>
          }
        >
          <form onSubmit={handleSaveConfig} className="space-y-4 py-2">
            {/* Test Connection Result Box */}
            {testResult && (
              <div className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                testResult.success
                  ? 'bg-[#287A55]/10 border-[#287A55]/30 text-[#287A55]'
                  : 'bg-[#B42318]/10 border-[#B42318]/30 text-[#B42318]'
              }`}>
                {testResult.success ? (
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5 text-[#287A55]" />
                ) : (
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5 text-[#B42318]" />
                )}
                <div>
                  <strong className="font-semibold block">
                    {testResult.success ? 'Connectivity Verified' : 'Connection Failed'}
                  </strong>
                  <span>{testResult.message}</span>
                </div>
              </div>
            )}

            {/* Dynamic Fields for Selected Integration */}
            <div className="space-y-4">
              {selectedIntegration.fields.map((field) => {
                const isSecret = field.type === 'password';
                const showCurrentSecret = showSecrets[field.key];
                const value = modalForm[field.key] ?? '';

                if (field.type === 'checkbox') {
                  return (
                    <div key={field.key} className="p-3 bg-[#F5F0E5]/30 border border-[#D9D6CF] rounded flex items-start gap-3">
                      <input
                        type="checkbox"
                        id={`field-${field.key}`}
                        checked={Boolean(value)}
                        onChange={(e) => handleFieldChange(field.key, e.target.checked)}
                        className="mt-1 h-4 w-4 rounded border-[#D9D6CF] text-[#06244B] focus:ring-[#06244B]"
                      />
                      <label htmlFor={`field-${field.key}`} className="text-xs cursor-pointer">
                        <span className="font-semibold text-[#06244B] block">{field.label}</span>
                        {field.helper && <span className="text-[#667085] text-[11px] mt-0.5 block">{field.helper}</span>}
                      </label>
                    </div>
                  );
                }

                if (field.type === 'select') {
                  return (
                    <div key={field.key} className="space-y-1">
                      <label className="block text-xs font-semibold uppercase tracking-wider text-[#06244B]">
                        {field.label} {field.required && <span className="text-[#A4432B]">*</span>}
                      </label>
                      <select
                        value={value}
                        onChange={(e) => handleFieldChange(field.key, e.target.value)}
                        className="w-full text-xs rounded border border-[#D9D6CF] bg-white py-2 px-3 text-[#202A35] focus:border-[#06244B] focus:outline-none focus:ring-1 focus:ring-[#06244B]"
                      >
                        {field.options?.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                      {field.helper && <p className="text-[11px] text-[#667085] mt-1">{field.helper}</p>}
                    </div>
                  );
                }

                return (
                  <div key={field.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-semibold uppercase tracking-wider text-[#06244B]">
                        {field.label} {field.required && <span className="text-[#A4432B]">*</span>}
                      </label>
                      {isSecret && selectedIntegration.configuredSecrets?.includes(field.key) && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#287A55]/10 text-[#287A55] border border-[#287A55]/25">
                          Configured on server — leave blank to keep existing
                        </span>
                      )}
                    </div>

                    <div className="relative">
                      <input
                        type={isSecret ? (showCurrentSecret ? 'text' : 'password') : 'text'}
                        value={value}
                        onChange={(e) => handleFieldChange(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        required={field.required}
                        className={`w-full text-xs rounded border border-[#D9D6CF] bg-white py-2 px-3 text-[#202A35] font-mono focus:border-[#06244B] focus:outline-none focus:ring-1 focus:ring-[#06244B] ${
                          isSecret ? 'pr-10' : ''
                        }`}
                      />

                      {isSecret && (
                        <button
                          type="button"
                          onClick={() => toggleSecretVisibility(field.key)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#667085] hover:text-[#06244B]"
                          tabIndex={-1}
                        >
                          {showCurrentSecret ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      )}
                    </div>

                    {field.helper && (
                      <p className="text-[11px] text-[#667085] mt-0.5">{field.helper}</p>
                    )}
                  </div>
                );
              })}
            </div>

            {selectedIntegration.id === 'lawpay' && selectedIntegration.configuredSecrets?.includes('secretKey') && <LawPayTestCharge />}

            {/* Security Notice */}
            <div className="p-3 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-900 flex items-start gap-2 mt-4">
              <Lock className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
              <div>
                <strong>Utah RPC 1.6 Confidentiality Notice:</strong> API keys and Client Secrets are used strictly for authorized firm tenant synchronization and encrypted in storage.
              </div>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}


