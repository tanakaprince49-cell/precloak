import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FlaskConical, Lock, Pencil, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import type {
  CategoryMeta,
  CustomRule,
  DetectionCategory,
  DetectionPolicyConfig,
  PhoneRegion,
} from '../lib/dataveil/types.ts';
import { HighlightedText } from './HighlightedText.tsx';

interface RulesViewProps {
  catalog: CategoryMeta[];
  policy: DetectionPolicyConfig | null;
  onRefresh: () => void;
}

const PHONE_REGIONS: Array<{ id: PhoneRegion; label: string }> = [
  { id: 'ALL', label: 'All regions' },
  { id: 'US', label: 'US / CA' },
  { id: 'UK', label: 'UK' },
  { id: 'INTL', label: 'International' },
];

/** Clean modern iOS/Linear-style toggle switch */
function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 ${
        checked ? 'bg-gradient-to-r from-blue-600 to-sky-500' : 'bg-slate-300/80'
      }`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 520, damping: 32 }}
        className={`h-5 w-5 rounded-full bg-white shadow-sm ${checked ? 'ml-auto' : ''}`}
      />
    </button>
  );
}

export function RulesView({ catalog, policy, onRefresh }: RulesViewProps) {
  const [nameInput, setNameInput] = useState('');
  const [idInput, setIdInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleFlags, setRuleFlags] = useState('g');
  const [ruleDescription, setRuleDescription] = useState('');
  const [ruleCategory, setRuleCategory] = useState<DetectionCategory>('custom');
  const [savingRule, setSavingRule] = useState(false);

  const [testSample, setTestSample] = useState('');
  const [testPattern, setTestPattern] = useState('');
  const [testResult, setTestResult] = useState<{
    sanitized_text: string;
    matched: boolean;
    masked_count: number;
  } | null>(null);
  const [testing, setTesting] = useState(false);

  const flashNotice = (msg: string) => {
    setNoticeMsg(msg);
    setTimeout(() => setNoticeMsg(null), 2200);
  };

  const updatePolicy = async (patch: Record<string, unknown>, successText: string) => {
    setErrorMsg(null);
    const res = await fetch('/api/rules/policy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data?.error?.message ?? 'Failed to update policy.');
      return;
    }
    flashNotice(successText);
    onRefresh();
  };

  const toggleCategory = (catId: DetectionCategory) => {
    if (!policy) return;
    const next = !policy.enabledCategories[catId];
    updatePolicy({ enabledCategories: { [catId]: next } }, `Rule ${next ? 'enabled' : 'disabled'}`);
  };

  const handleAddConfiguredName = () => {
    const trimmed = nameInput.trim();
    if (!policy || trimmed.length < 2) return;
    setNameInput('');
    updatePolicy({ configuredNames: [...policy.configuredNames, trimmed] }, 'Name added');
  };

  const handleRemoveConfiguredName = (target: string) => {
    if (!policy) return;
    updatePolicy(
      { configuredNames: policy.configuredNames.filter((n) => n !== target) },
      'Name removed'
    );
  };

  const handleAddIdentifier = () => {
    const trimmed = idInput.trim();
    if (!policy || trimmed.length < 3) return;
    setIdInput('');
    updatePolicy(
      { configuredIdentifiers: [...policy.configuredIdentifiers, trimmed] },
      'Identifier added'
    );
  };

  const handleRemoveIdentifier = (target: string) => {
    if (!policy) return;
    updatePolicy(
      { configuredIdentifiers: policy.configuredIdentifiers.filter((n) => n !== target) },
      'Identifier removed'
    );
  };

  const startEditRule = (rule: CustomRule) => {
    setEditingId(rule.id);
    setRuleName(rule.name);
    setRulePattern(rule.pattern);
    setRuleFlags(rule.flags ?? 'g');
    setRuleDescription(rule.description ?? '');
    setRuleCategory(rule.category);
    setTestPattern(rule.pattern);
    setErrorMsg(null);
  };

  const resetRuleForm = () => {
    setEditingId(null);
    setRuleName('');
    setRulePattern('');
    setRuleFlags('g');
    setRuleDescription('');
    setRuleCategory('custom');
  };

  const handleSaveCustomRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavingRule(true);

    try {
      const url = editingId ? `/api/rules/custom/${editingId}` : '/api/rules/custom';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: ruleName,
          category: ruleCategory,
          pattern: rulePattern,
          flags: ruleFlags,
          description: ruleDescription,
          enabled: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? 'Could not save custom rule.');
        return;
      }
      resetRuleForm();
      flashNotice(editingId ? 'Rule updated' : 'Rule created');
      onRefresh();
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleCustomRule = async (rule: CustomRule) => {
    setErrorMsg(null);
    const res = await fetch(`/api/rules/custom/${rule.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !rule.enabled }),
    });
    if (res.ok) {
      flashNotice(`${rule.name} ${!rule.enabled ? 'enabled' : 'paused'}`);
      onRefresh();
    }
  };

  const handleDeleteCustomRule = async (id: string) => {
    setErrorMsg(null);
    const res = await fetch(`/api/rules/custom/${id}`, { method: 'DELETE' });
    if (res.ok) {
      if (editingId === id) resetRuleForm();
      flashNotice('Rule deleted');
      onRefresh();
    }
  };

  const handleTestRule = async () => {
    if (!testPattern.trim() || !testSample.trim()) {
      setErrorMsg('Provide both a regex pattern and text to preview.');
      return;
    }
    setErrorMsg(null);
    setTesting(true);
    try {
      const res = await fetch('/api/rules/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pattern: testPattern,
          flags: 'g',
          category: 'custom',
          sampleText: testSample,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? 'Rule test failed.');
        setTestResult(null);
        return;
      }
      setTestResult(data);
    } finally {
      setTesting(false);
    }
  };

  const secretCatalog = catalog.filter((c) => c.group === 'secret');
  const personalCatalog = catalog.filter((c) => c.group === 'personal');

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B1528] sm:text-4xl">
            Detection rules
          </h1>
          <p className="mt-1.5 text-sm text-[#526480]">
            Fine-tune built-in detectors, explicit identifier lists, and custom regex patterns.
          </p>
        </div>
        <AnimatePresence>
          {noticeMsg && (
            <motion.span
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="text-xs font-semibold text-blue-700"
            >
              {noticeMsg}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm font-medium text-red-700"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="lg-surface rounded-3xl overflow-hidden">
          <div className="flex items-center justify-between border-b lg-hairline px-6 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0B1528]">Secrets</h2>
              <p className="text-xs text-[#526480]">Always blocked from automatic restoration</p>
            </div>
            <Lock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="divide-y divide-blue-200/35">
            {secretCatalog.map((item) => {
              const enabled = policy?.enabledCategories[item.id] ?? false;
              return (
                <div key={item.id} className="flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-white/40 transition-colors">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0B1528]">{item.label}</p>
                    <p className="text-xs text-[#526480]">{item.description}</p>
                  </div>
                  <ToggleSwitch
                    checked={enabled}
                    onChange={() => toggleCategory(item.id)}
                    label={`Toggle ${item.label}`}
                  />
                </div>
              );
            })}
          </div>
        </section>

        <div className="space-y-5">
          <section className="lg-surface rounded-3xl overflow-hidden">
            <div className="border-b lg-hairline px-6 py-4">
              <h2 className="font-display text-base font-semibold text-[#0B1528]">
                Personal information
              </h2>
              <p className="text-xs text-[#526480]">Opt-in restoration supported</p>
            </div>
            <div className="divide-y divide-blue-200/35">
              {personalCatalog.map((item) => {
                const enabled = policy?.enabledCategories[item.id] ?? false;
                return (
                  <div key={item.id} className="flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-white/40 transition-colors">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0B1528]">{item.label}</p>
                      <p className="text-xs text-[#526480]">{item.description}</p>
                    </div>
                    <ToggleSwitch
                      checked={enabled}
                      onChange={() => toggleCategory(item.id)}
                      label={`Toggle ${item.label}`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="border-t lg-hairline bg-white/30 px-6 py-4 space-y-2.5">
              <p className="text-xs font-semibold text-[#1E3A63]">Phone region profile</p>
              <div className="inline-flex flex-wrap gap-1 rounded-xl bg-blue-950/[0.04] p-1">
                {PHONE_REGIONS.map((region) => {
                  const active = policy?.phoneRegion === region.id;
                  return (
                    <button
                      key={region.id}
                      type="button"
                      onClick={() => updatePolicy({ phoneRegion: region.id }, `Region: ${region.label}`)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                        active ? 'bg-blue-600 text-white shadow-sm' : 'text-[#526480] hover:text-[#0B1528]'
                      }`}
                    >
                      {region.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="lg-surface rounded-3xl p-6 space-y-5">
            <div className="space-y-2.5">
              <h3 className="font-display text-sm font-semibold text-[#0B1528]">Configured names</h3>
              <div className="flex gap-2">
                <input
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Add a name to detect"
                  className="saas-input flex-1 rounded-xl px-3.5 py-2 text-xs"
                  onKeyDown={(e) => e.key === 'Enter' && handleAddConfiguredName()}
                />
                <button
                  type="button"
                  onClick={handleAddConfiguredName}
                  className="btn-secondary-saas inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
              {(policy?.configuredNames ?? []).length > 0 && (
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {policy!.configuredNames.map((name) => (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200/80 bg-white/80 px-2.5 py-1 font-medium text-[#1E3A63]"
                    >
                      {name}
                      <button
                        type="button"
                        aria-label={`Remove ${name}`}
                        onClick={() => handleRemoveConfiguredName(name)}
                        className="text-[#7E90AC] hover:text-red-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2.5 border-t lg-hairline pt-4">
              <h3 className="font-display text-sm font-semibold text-[#0B1528]">
                Configured identifiers
              </h3>
              <div className="flex gap-2">
                <input
                  value={idInput}
                  onChange={(e) => setIdInput(e.target.value)}
                  placeholder="Add an identifier to detect"
                  className="saas-input flex-1 rounded-xl px-3.5 py-2 font-mono text-xs"
                  onKeyDown={(e) => e.key === 'Enter' && handleAddIdentifier()}
                />
                <button
                  type="button"
                  onClick={handleAddIdentifier}
                  className="btn-secondary-saas inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
              {(policy?.configuredIdentifiers ?? []).length > 0 && (
                <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                  {policy!.configuredIdentifiers.map((val) => (
                    <span
                      key={val}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200/80 bg-white/80 px-2.5 py-1 text-[#1E3A63]"
                    >
                      {val}
                      <button
                        type="button"
                        aria-label={`Remove ${val}`}
                        onClick={() => handleRemoveIdentifier(val)}
                        className="text-[#7E90AC] hover:text-red-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Custom Rules CRUD + Tester */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <section className="lg-surface rounded-3xl p-6 lg:col-span-3 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0B1528]">Custom regex rules</h2>
            <p className="text-xs text-[#526480]">
              Validated automatically to block malformed syntax and nested quantifiers.
            </p>
          </div>

          <form onSubmit={handleSaveCustomRule} className="space-y-3 border-b lg-hairline pb-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                required
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="Rule name"
                className="saas-input rounded-xl px-3.5 py-2 text-xs"
              />
              <select
                value={ruleCategory}
                onChange={(e) => setRuleCategory(e.target.value as DetectionCategory)}
                className="saas-input rounded-xl px-3.5 py-2 text-xs"
              >
                <option value="custom">Category: Custom</option>
                <option value="personal_id">Category: Personal ID</option>
                <option value="api_key">Category: API Key (secret)</option>
              </select>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <input
                required
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
                placeholder="Regex pattern"
                className="saas-input rounded-xl px-3.5 py-2 font-mono text-xs sm:col-span-3"
              />
              <input
                value={ruleFlags}
                onChange={(e) => setRuleFlags(e.target.value)}
                placeholder="Flags"
                className="saas-input rounded-xl px-3.5 py-2 font-mono text-xs"
              />
            </div>
            <input
              value={ruleDescription}
              onChange={(e) => setRuleDescription(e.target.value)}
              placeholder="Optional description"
              className="saas-input w-full rounded-xl px-3.5 py-2 text-xs"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingRule}
                className="btn-primary-saas rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {editingId ? 'Save changes' : 'Add rule'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetRuleForm}
                  className="btn-secondary-saas rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          {(policy?.customRules ?? []).length === 0 ? (
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <div className="lg-well mb-2.5 flex h-10 w-10 items-center justify-center rounded-2xl text-blue-500">
                <SlidersHorizontal className="h-4 w-4" />
              </div>
              <p className="text-xs font-semibold text-[#1E3A63]">No custom rules yet</p>
              <p className="mt-0.5 text-[11px] text-[#7E90AC]">Create a rule above to detect internal codes or IDs.</p>
            </div>
          ) : (
            <div className="divide-y divide-blue-200/35">
              {policy!.customRules.map((rule) => (
                <div key={rule.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#0B1528]">
                      {rule.name}{' '}
                      <span className="ml-1.5 text-xs font-normal text-[#526480]">
                        · {rule.category}
                      </span>
                    </p>
                    <p className="mt-0.5 truncate font-mono text-xs text-indigo-700">
                      /{rule.pattern}/{rule.flags ?? 'g'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ToggleSwitch
                      checked={rule.enabled}
                      onChange={() => handleToggleCustomRule(rule)}
                      label={`Toggle ${rule.name}`}
                    />
                    <button
                      type="button"
                      aria-label={`Edit ${rule.name}`}
                      onClick={() => startEditRule(rule)}
                      className="rounded-lg p-1.5 text-[#526480] hover:bg-white/80 hover:text-[#0B1528]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${rule.name}`}
                      onClick={() => handleDeleteCustomRule(rule.id)}
                      className="rounded-lg p-1.5 text-[#526480] hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg-surface rounded-3xl p-6 lg:col-span-2 space-y-4">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-blue-600" />
            <h2 className="font-display text-base font-semibold text-[#0B1528]">Rule tester</h2>
          </div>
          <div className="space-y-3">
            <input
              value={testPattern}
              onChange={(e) => setTestPattern(e.target.value)}
              placeholder="Regex pattern"
              className="saas-input w-full rounded-xl px-3.5 py-2 font-mono text-xs"
            />
            <textarea
              rows={5}
              value={testSample}
              onChange={(e) => setTestSample(e.target.value)}
              placeholder="Paste text to test against your pattern..."
              className="saas-input w-full rounded-xl p-3.5 font-mono text-xs"
            />
            <button
              type="button"
              onClick={handleTestRule}
              disabled={testing}
              className="btn-secondary-saas w-full rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-60"
            >
              {testing ? 'Testing...' : 'Preview matches'}
            </button>
          </div>

          {testResult && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-2 border-t lg-hairline pt-4"
            >
              <p className="text-xs font-semibold text-[#526480] tabular-nums">
                {testResult.matched
                  ? `${testResult.masked_count} match${testResult.masked_count === 1 ? '' : 'es'} replaced`
                  : 'No matches found'}
              </p>
              <div className="lg-well rounded-2xl p-3.5">
                <HighlightedText text={testResult.sanitized_text} />
              </div>
            </motion.div>
          )}
        </section>
      </div>
    </div>
  );
}
