import React, { useState, useEffect } from 'react';
import { User, ShieldCheck, Mail, Phone, MapPin, DollarSign, FileText } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useToast } from '../../../components/ui/Toast';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { immigrationService } from '../../../services/immigrationService';

export function PartyModal({ isOpen, onClose, party = null, matters = [], onSaveParty }) {
  const isEditing = Boolean(party);
  const { addToast } = useToast();

  const [matterId, setMatterId] = useCaseChoice(matters);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [role, setRole] = useState('Beneficiary');
  const [subType, setSubType] = useState('Foreign National Spouse');
  const [alienNumber, setAlienNumber] = useState('');
  const [citizenshipStatus, setCitizenshipStatus] = useState('Citizen of Mexico');
  const [countryOfBirth, setCountryOfBirth] = useState('');
  const [nationality, setNationality] = useState('');
  const [passportNumberLast4, setPassportNumberLast4] = useState('');
  const [visaCategory, setVisaCategory] = useState('');
  const [i94Number, setI94Number] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [statusExpirationDate, setStatusExpirationDate] = useState('');
  const [uscisReceiptNumber, setUscisReceiptNumber] = useState('');
  const [priorityDate, setPriorityDate] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [annualIncome, setAnnualIncome] = useState(0);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (party) {
      setMatterId(party.matterId || '');
      setName(party.name || '');
      setRole(party.role || party.relationshipRole || 'Beneficiary');
      setSubType(party.subType || '');
      setAlienNumber(party.alienNumber || '');
      setCitizenshipStatus(party.citizenshipStatus || party.citizenship || '');
      setCountryOfBirth(party.countryOfBirth || '');
      setNationality(party.nationality || '');
      setPassportNumberLast4(party.passportNumberLast4 || '');
      setVisaCategory(party.visaCategory || '');
      setI94Number(party.i94Number || '');
      setEntryDate(party.entryDate ? String(party.entryDate).split('T')[0] : '');
      setStatusExpirationDate(party.statusExpirationDate ? String(party.statusExpirationDate).split('T')[0] : '');
      setUscisReceiptNumber(party.uscisReceiptNumber || '');
      setPriorityDate(party.priorityDate ? String(party.priorityDate).split('T')[0] : '');
      setEmail(party.email || '');
      setPhone(party.phone || '');
      setAddress(party.address || '');
      setAnnualIncome(party.annualIncome || party.currentAnnualIncome || 0);
      setNotes(party.notes || '');
    } else {
      setMatterId(null);
      setName('');
      setRole('Beneficiary');
      setSubType('Foreign National Applicant');
      setAlienNumber('');
      setCitizenshipStatus('');
      setCountryOfBirth('');
      setNationality('');
      setPassportNumberLast4('');
      setVisaCategory('');
      setI94Number('');
      setEntryDate('');
      setStatusExpirationDate('');
      setUscisReceiptNumber('');
      setPriorityDate('');
      setEmail('');
      setPhone('');
      setAddress('');
      setAnnualIncome(0);
      setNotes('');
    }
  }, [party, isOpen, matters]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      addToast('Please enter party name.', 'error');
      return;
    }
    const targetMatterId = matterId || party?.matterId;
    if (!targetMatterId) {
      addToast('Create or select an Immigration matter before saving a party to the database.', 'error');
      return;
    }

    setSaving(true);
    try {
      const apiPayload = {
        name: name.trim(),
        relationshipRole: role,
        citizenship: citizenshipStatus.trim() || null,
        countryOfBirth: countryOfBirth.trim() || null,
        nationality: nationality.trim() || null,
        passportNumberLast4: passportNumberLast4.trim() || null,
        visaCategory: visaCategory.trim() || null,
        i94Number: i94Number.trim() || null,
        entryDate: entryDate || null,
        statusExpirationDate: statusExpirationDate || null,
        uscisReceiptNumber: uscisReceiptNumber.trim() || null,
        priorityDate: priorityDate || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        address: address.trim() || null,
      };
      const persisted = isEditing && party?.id
        ? await immigrationService.updateParty(targetMatterId, party.id, apiPayload)
        : await immigrationService.createParty(targetMatterId, apiPayload);

      const uiRecord = {
        ...persisted,
        matterId: targetMatterId,
        role: persisted?.relationshipRole || role,
        subType: subType || persisted?.relationshipRole || role,
        alienNumber: alienNumber || (role === 'Petitioner' ? 'None (U.S. Citizen)' : 'Pending'),
        citizenshipStatus: persisted?.citizenship || citizenshipStatus,
        annualIncome: Number(annualIncome) || 0,
        currentAnnualIncome: Number(annualIncome) || 0,
        notes,
      };

      if (onSaveParty) onSaveParty(uiRecord);
      addToast(
        isEditing ? `Updated profile for ${name} in database.` : `Party ${name} saved to database.`,
        'success'
      );
      onClose();
    } catch (err) {
      addToast(err?.message || 'Failed to save immigration party to database.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? `Edit Immigration Party: ${party?.name}` : 'Add New Immigration Party / Sponsor'}
      subtitle="Dual-party record management for USCIS and EOIR proceedings"
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {matters.length > 0 && (
          <div>
            <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
              Immigration Matter *
            </label>
            <select
              value={matterId}
              onChange={(e) => setMatterId(e.target.value)}
              disabled={isEditing}
              className="w-full text-xs p-2.5 rounded border border-[#D9D6CF] bg-white font-medium disabled:bg-slate-100"
            >
              <option value="">Choose a matter…</option>
              {matters.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.matterNumber} — {m.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
              Immigration Role
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full text-xs p-2.5 rounded border border-[#D9D6CF] bg-white font-medium"
            >
              <option value="Beneficiary">Beneficiary (Foreign National)</option>
              <option value="Petitioner">Petitioner (USC / LPR / Employer)</option>
              <option value="Joint Sponsor">Joint Sponsor (Form I-864)</option>
            </select>
          </div>
          <div>
            <Input
              label="Party Classification / Sub-Type"
              value={subType}
              onChange={(e) => setSubType(e.target.value)}
              placeholder="e.g. Foreign National Spouse, Corporate Sponsor"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Input
              label="Full Legal Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Carlos Vega-Gomez"
              required
            />
          </div>
          <div>
            <Input
              label="Alien Registration Number (A-Number)"
              value={alienNumber}
              onChange={(e) => setAlienNumber(e.target.value)}
              placeholder="A-###-###-###"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Input
              label="Citizenship Status / Country"
              value={citizenshipStatus}
              onChange={(e) => setCitizenshipStatus(e.target.value)}
              placeholder="e.g. Citizen of Mexico, U.S. Citizen"
              required
            />
          </div>
          <div>
            <Input
              label="Current Annual Income ($)"
              type="number"
              value={annualIncome}
              onChange={(e) => setAnnualIncome(Number(e.target.value))}
              placeholder="Form I-864 evaluation"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <Input label="Country of Birth" value={countryOfBirth} onChange={(e) => setCountryOfBirth(e.target.value)} placeholder="e.g. Mexico" />
          </div>
          <div>
            <Input label="Nationality" value={nationality} onChange={(e) => setNationality(e.target.value)} placeholder="e.g. Mexican" />
          </div>
          <div>
            <Input label="Passport Last 4" value={passportNumberLast4} onChange={(e) => setPassportNumberLast4(e.target.value)} placeholder="1234" maxLength={10} />
          </div>
          <div>
            <Input label="Visa Category" value={visaCategory} onChange={(e) => setVisaCategory(e.target.value)} placeholder="e.g. IR-1, H-1B" />
          </div>
          <div>
            <Input label="I-94 Arrival #" value={i94Number} onChange={(e) => setI94Number(e.target.value)} placeholder="I-94 Number" />
          </div>
          <div>
            <Input label="USCIS Receipt #" value={uscisReceiptNumber} onChange={(e) => setUscisReceiptNumber(e.target.value)} placeholder="IOE / WAC / LIN" />
          </div>
          <div>
            <Input label="Last Entry Date" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
          </div>
          <div>
            <Input label="Status Expires" type="date" value={statusExpirationDate} onChange={(e) => setStatusExpirationDate(e.target.value)} />
          </div>
          <div>
            <Input label="Priority Date" type="date" value={priorityDate} onChange={(e) => setPriorityDate(e.target.value)} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Input
              label="Email Address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="client@example.com"
            />
          </div>
          <div>
            <Input
              label="Phone Number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(801) 555-0100"
            />
          </div>
        </div>

        <div>
          <Input
            label="Physical Street Address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Street, City, State, ZIP"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
            Notes &amp; Representation Scope
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Immigration history notes, joint sponsor disclosures..."
            className="w-full text-xs p-2 rounded border border-[#D9D6CF]"
          />
        </div>

        <div className="pt-3 border-t border-[#D9D6CF] flex justify-end gap-2">
          <Button size="sm" variant="outline" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" type="submit" disabled={saving}>
            {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Party Profile'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

