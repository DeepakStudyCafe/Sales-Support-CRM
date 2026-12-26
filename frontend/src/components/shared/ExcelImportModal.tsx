"use client";

import React, { useState, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FileSpreadsheet,
  Upload,
  Download,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Loader2,
  ArrowRight,
  ArrowLeft,
  FileCheck,
  Users,
  Tag,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import api from '@/services/api';
import { toast } from 'sonner';

export interface ExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  module: 'leads' | 'customers' | 'tickets' | 'demos' | 'future-updates';
  title?: string;
  onSuccess?: () => void;
}

interface ParsedRow {
  _rowNumber: number;
  _isValid: boolean;
  _errors: string[];
  [key: string]: any;
}

interface DemosMetaOptions {
  supportNames: string[];
  salesNames: string[];
  sources: string[];
  statuses: string[];
  clientTypes: string[];
}

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  isOpen,
  onClose,
  module,
  title,
  onSuccess,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [file, setFile] = useState<File | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedRow[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [filterView, setFilterView] = useState<'all' | 'valid' | 'invalid'>('all');
  const [isUploading, setIsUploading] = useState(false);
  const [batchName, setBatchName] = useState('');
  const [assignedTo, setAssignedTo] = useState('unassigned');
  const [assignableUsers, setAssignableUsers] = useState<any[]>([]);
  const [demosMeta, setDemosMeta] = useState<DemosMetaOptions | null>(null);
  const [uploadErrorBanner, setUploadErrorBanner] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<{
    total: number;
    imported: number;
    failed: number;
    errors: Array<{ row: number; field: string; message: string }>;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load active assignable employees when modal opens for leads, or live dropdown metadata for demos
  React.useEffect(() => {
    if (!isOpen) return;
    if (module === 'leads') {
      api.get('/users/assignable')
        .catch(() => api.get('/users?limit=100&isActive=true'))
        .then((res) => {
          if (res.data?.success && Array.isArray(res.data?.data)) {
            setAssignableUsers(res.data.data);
          }
        })
        .catch(() => {});
    } else if (module === 'demos') {
      api.get('/demos/meta')
        .then((res) => {
          if (res.data?.success && res.data?.data) {
            const d = res.data.data;
            setDemosMeta({
              supportNames: Array.isArray(d.supportUsers) ? d.supportUsers.map((u: any) => String(u.name || '').trim()).filter(Boolean) : [],
              salesNames: Array.isArray(d.salesUsers) ? d.salesUsers.map((u: any) => String(u.name || '').trim()).filter(Boolean) : [],
              sources: Array.isArray(d.sources) ? d.sources.map((s: any) => String(s || '').trim()).filter(Boolean) : [],
              statuses: Array.isArray(d.statuses) && d.statuses.length > 0
                ? d.statuses
                : ['Demo Done', 'Payment done', 'Half Demo', 'Token Amount', 'Scheduled', 'Rescheduled', 'Pending', 'No Show', 'Subscription Declined', 'Cancelled'],
              clientTypes: Array.isArray(d.clientTypes) && d.clientTypes.length > 0
                ? d.clientTypes
                : ['Trial', 'New', 'Existing'],
            });
          }
        })
        .catch(() => {});
    }
  }, [isOpen, module]);

  const resetState = () => {
    setStep(1);
    setFile(null);
    setParsedRows([]);
    setColumns([]);
    setFilterView('all');
    setIsUploading(false);
    setBatchName('');
    setAssignedTo('unassigned');
    setUploadErrorBanner(null);
    setImportResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  // Download Sample Template
  const handleDownloadTemplate = async () => {
    try {
      const response = await api.get(`/bulk/template/${module}`, {
        responseType: 'blob',
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${module}_import_template.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success(`Downloaded ${module} import template.`);
    } catch (err: any) {
      toast.error('Failed to download template: ' + (err.response?.data?.message || err.message));
    }
  };

  // Parse File in Browser
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    if (!selectedFile.name.match(/\.(xlsx|xls|csv)$/i)) {
      toast.error('Please upload a valid .xlsx or .xls Excel spreadsheet');
      return;
    }

    setFile(selectedFile);
    parseExcel(selectedFile);
  };

  const readField = (row: any, candidates: string[]): string => {
    for (const key of candidates) {
      const val = row?.[key];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
    const normalize = (k: string) => k.trim().toLowerCase().replace(/[\s_-]+/g, '');
    const set = new Set(candidates.map(normalize));
    for (const [k, val] of Object.entries(row || {})) {
      if (val !== undefined && val !== null && set.has(normalize(k))) {
        const s = String(val).trim();
        if (s !== '') return s;
      }
    }
    return '';
  };

  const validateRow = (row: any, mod: string, metaOverride?: DemosMetaOptions | null): string[] => {
    const errs: string[] = [];
    if (mod === 'leads') {
      const fn = readField(row, ['Name', 'Full Name', 'Lead Name', 'name', 'full_name', 'First Name', 'firstName', 'first_name']);
      const phone = readField(row, ['Phone', 'phone', 'Mobile', 'Phone Number', 'Mobile Number']);
      const email = readField(row, ['Email', 'email', 'Email Address']);
      if (!fn) errs.push('Name is required');
      if (!phone || phone.replace(/\D/g, '').length < 8) {
        errs.push('Valid Phone number required (min 8 digits)');
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errs.push('Invalid email format');
      }
    } else if (mod === 'customers') {
      const email = readField(row, ['Email', 'email', 'Email Address']);
      const phone = readField(row, ['Phone', 'phone', 'Mobile', 'Phone Number']);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errs.push('Valid Email is required');
      }
      if (!phone) errs.push('Phone is required');
    } else if (mod === 'tickets') {
      const t = readField(row, ['Title', 'title']);
      if (!t) errs.push('Title is required');
    } else if (mod === 'demos') {
      const meta = metaOverride ?? demosMeta;
      const clientTypeAllowed = meta?.clientTypes || ['Trial', 'New', 'Existing'];
      const statusAllowed = meta?.statuses || [
        'Demo Done',
        'Payment done',
        'Half Demo',
        'Token Amount',
        'Scheduled',
        'Rescheduled',
        'Pending',
        'No Show',
        'Subscription Declined',
        'Cancelled',
      ];
      const matchesList = (val: string, list: string[]) =>
        list.some((opt) => opt.trim().toLowerCase() === val.trim().toLowerCase());

      const dt = readField(row, ['Demo Date & Time', 'Demo Date', 'Date', 'Date & Time', 'demo_date_text']);
      const client = readField(row, ['Client Name', 'Client', 'Name', 'client_name']);
      const contact = readField(row, ['Client Contact', 'Contact', 'Phone', 'Mobile', 'client_contact']);
      const clientType = readField(row, ['Client Type', 'Type', 'Customer Type', 'Demo Type', 'client_type']);
      const tech = readField(row, ['Technical Person', 'Technical', 'Tech Person', 'technical_person']);
      const status = readField(row, ['Status', 'Demo Status', 'status']);
      const agent = readField(row, ['Sales Agent Name', 'Agent Name', 'Agent', 'agent_name']);
      const src = readField(row, ['Source', 'Lead Source', 'source']);
      const pay = readField(row, ['Payment received', 'Payment Received', 'Payment', 'Amount', 'payment_received']);

      if (!dt) errs.push('Demo Date & Time is required');
      if (!client) errs.push('Client Name is required');
      if (!contact || contact.replace(/\D/g, '').length < 6) {
        errs.push('Client Contact is required');
      }
      if (!clientType) {
        errs.push(`Client Type is required (Allowed: ${clientTypeAllowed.join(', ')})`);
      } else if (!matchesList(clientType, clientTypeAllowed)) {
        errs.push(`Invalid Client Type "${clientType}" — Allowed: ${clientTypeAllowed.join(', ')}`);
      }
      if (tech && tech.toLowerCase() !== 'unassigned' && meta && meta.supportNames.length > 0 && !matchesList(tech, meta.supportNames)) {
        errs.push(`Invalid Technical Person "${tech}" — Allowed: ${meta.supportNames.join(', ')}`);
      }
      if (!status) {
        errs.push(`Status is required (Allowed: ${statusAllowed.join(', ')})`);
      } else if (!matchesList(status, statusAllowed)) {
        errs.push(`Invalid Status "${status}" — Allowed: ${statusAllowed.join(', ')}`);
      }
      if (!agent) {
        errs.push('Sales Agent Name is required');
      } else if (meta && meta.salesNames.length > 0 && !matchesList(agent, meta.salesNames)) {
        errs.push(`Invalid Sales Agent Name "${agent}" — Allowed: ${meta.salesNames.join(', ')}`);
      }
      if (!src) {
        errs.push('Source is required');
      } else if (meta && meta.sources.length > 0 && !matchesList(src, meta.sources)) {
        errs.push(`Invalid Source "${src}" — Allowed: ${meta.sources.join(', ')}`);
      }
      if (pay) {
        const cleaned = pay.replace(/[₹,\s]/g, '');
        if (cleaned && (Number.isNaN(Number(cleaned)) || Number(cleaned) < 0)) {
          errs.push('Payment received must be a numeric amount');
        }
      }
    } else if (mod === 'future-updates') {
      const toolName = readField(row, ['Tools to be added', 'Tool', 'Feature', 'Update', 'Description', 'tool_name']);
      if (!toolName) errs.push('Tools to be added is required');
    }
    return errs;
  };

  // Re-validate Demo rows if /demos/meta resolves slightly after file parsing
  React.useEffect(() => {
    if (module === 'demos' && demosMeta && parsedRows.length > 0) {
      setParsedRows((prev) =>
        prev.map((r) => {
          const errs = validateRow(r, 'demos', demosMeta);
          return { ...r, _isValid: errs.length === 0, _errors: errs };
        })
      );
    }
  }, [demosMeta, module]);

  const parseExcel = async (fileToParse: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheet =
          workbook.SheetNames.find((s) => s.trim().toLowerCase() === 'data') || workbook.SheetNames[0];
        const rawSheetRows = XLSX.utils.sheet_to_json<Record<string, any>>(workbook.Sheets[firstSheet], {
          defval: '',
        });
        const rawRows = rawSheetRows.map((r) => {
          const cleaned: Record<string, any> = {};
          for (const [k, v] of Object.entries(r)) {
            const trimmedKey = k.trim();
            if (!(trimmedKey in cleaned) || (v !== undefined && v !== null && String(v).trim() !== '')) {
              cleaned[trimmedKey] = v;
            }
          }
          return cleaned;
        });

        if (rawRows.length === 0) {
          toast.error('The selected file contains no records.');
          return;
        }

        const cols = Object.keys(rawRows[0] || {}).filter(k => !k.startsWith('_'));
        setColumns(cols);

        const processed: ParsedRow[] = rawRows.map((r, index) => {
          const errs = validateRow(r, module);
          return {
            ...r,
            _rowNumber: index + 2,
            _isValid: errs.length === 0,
            _errors: errs,
          };
        });

        setUploadErrorBanner(null);
        setParsedRows(processed);
        setStep(2);
        const invalidRows = processed.filter((r) => !r._isValid).length;
        if (module === 'demos' && invalidRows > 0) {
          setFilterView('invalid');
          toast.error(`${invalidRows} row(s) have invalid dropdown or required values. Fix all errors before uploading.`);
        } else {
          setFilterView('all');
          toast.success(`Loaded ${processed.length} records. Review validation below.`);
        }
      } catch (err: any) {
        toast.error('Failed to parse Excel file: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(fileToParse);
  };

  // Submit to Backend
  const handleExecuteImport = async () => {
    if (module === 'demos' && invalidCount > 0) {
      toast.error(`Upload blocked: ${invalidCount} row(s) have invalid values. Fix all errors in Excel before uploading.`);
      return;
    }

    const validRows = parsedRows.filter(r => r._isValid);
    if (validRows.length === 0) {
      toast.error('No valid rows found to import.');
      return;
    }

    setIsUploading(true);
    setUploadErrorBanner(null);
    try {
      // Send valid rows directly as JSON payload with batchName & assignedTo for leads
      const payload: any = { records: validRows };
      if (module === 'leads') {
        if (batchName.trim()) payload.batchName = batchName.trim();
        if (assignedTo && assignedTo !== 'unassigned') payload.assignedTo = assignedTo;
      }
      const response = await api.post(`/bulk/import/${module}`, payload);

      const resData = response.data?.data || {
        total: validRows.length,
        imported: validRows.length,
        failed: 0,
        errors: [],
      };

      setImportResult(resData);
      setStep(3);
      toast.success(response.data?.message || `Successfully imported records.`);
      if (onSuccess) onSuccess();
    } catch (err: any) {
      const apiMsg = err.response?.data?.message || err.message;
      const apiErrors: Array<{ row: number; field: string; message: string }> =
        err.response?.data?.data?.errors || [];
      if (apiErrors.length > 0) {
        const byRow = new Map<number, string[]>();
        for (const e of apiErrors) {
          const list = byRow.get(e.row) || [];
          list.push(`${e.field}: ${e.message}`);
          byRow.set(e.row, list);
        }
        setParsedRows((prev) =>
          prev.map((r) => {
            const rowErrs = byRow.get(r._rowNumber);
            return rowErrs ? { ...r, _isValid: false, _errors: rowErrs } : r;
          })
        );
        setFilterView('invalid');
        setUploadErrorBanner(apiMsg);
      }
      toast.error('Import blocked: ' + apiMsg);
    } finally {
      setIsUploading(false);
    }
  };

  // Export Errors Report
  const handleDownloadErrorReport = () => {
    const backendErrors = importResult?.errors || [];
    const localInvalid = parsedRows.filter(r => !r._isValid);

    if (backendErrors.length === 0 && localInvalid.length === 0) {
      toast.info('No errors to export.');
      return;
    }

    let errorRows: any[] = [];
    if (backendErrors.length > 0) {
      errorRows = backendErrors.map(err => {
        const originalRow = parsedRows.find(r => r._rowNumber === err.row) || parsedRows[err.row - 2] || parsedRows[0] || {};
        const { _rowNumber, _isValid, _errors, ...dataFields } = originalRow;
        return {
          'Excel Row': err.row,
          'Failed Field': err.field,
          'Failure Reason': err.message,
          ...dataFields,
        };
      });
    } else {
      errorRows = localInvalid.map(r => {
        const { _rowNumber, _isValid, _errors, ...dataFields } = r;
        return {
          'Excel Row': _rowNumber,
          'Failed Field': 'Validation',
          'Failure Reason': _errors.join('; '),
          ...dataFields,
        };
      });
    }

    const ws = XLSX.utils.json_to_sheet(errorRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Import Failures');
    XLSX.writeFile(wb, `${module}_import_errors_${Date.now()}.xlsx`);
    toast.success(`Downloaded error report with ${errorRows.length} failed record(s).`);
  };

  const validCount = parsedRows.filter(r => r._isValid).length;
  const invalidCount = parsedRows.filter(r => !r._isValid).length;

  const displayRows = parsedRows.filter(r => {
    if (filterView === 'valid') return r._isValid;
    if (filterView === 'invalid') return !r._isValid;
    return true;
  });

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-6 overflow-hidden">
        <DialogHeader className="pb-3 border-b">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 rounded-lg">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold">
                {title || `Bulk Import ${module.charAt(0).toUpperCase() + module.slice(1)} via Excel`}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Upload .xlsx spreadsheet with validation, preview, and automatic error handling
              </DialogDescription>
            </div>
          </div>

          {/* Stepper Indicator */}
          <div className="flex items-center justify-between pt-4 px-8">
            <div className={`flex items-center gap-2 text-xs font-semibold ${step >= 1 ? 'text-primary' : 'text-muted-foreground'}`}>
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${step >= 1 ? 'bg-primary text-primary-foreground font-bold' : 'bg-muted'}`}>1</span>
              Upload & Template
            </div>
            <div className={`h-0.5 flex-1 mx-4 ${step >= 2 ? 'bg-primary' : 'bg-muted'}`} />
            <div className={`flex items-center gap-2 text-xs font-semibold ${step >= 2 ? 'text-primary' : 'text-muted-foreground'}`}>
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${step >= 2 ? 'bg-primary text-primary-foreground font-bold' : 'bg-muted'}`}>2</span>
              Preview & Validate
            </div>
            <div className={`h-0.5 flex-1 mx-4 ${step >= 3 ? 'bg-primary' : 'bg-muted'}`} />
            <div className={`flex items-center gap-2 text-xs font-semibold ${step >= 3 ? 'text-primary' : 'text-muted-foreground'}`}>
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${step >= 3 ? 'bg-primary text-primary-foreground font-bold' : 'bg-muted'}`}>3</span>
              Results
            </div>
          </div>
        </DialogHeader>

        {/* STEP 1: Upload and Template */}
        {step === 1 && (
          <div className="py-6 space-y-5 overflow-y-auto">
            {/* Step 1A: Batch Name & Employee Assignment Configuration */}
            {module === 'leads' && (
              <div className="p-4 rounded-xl border bg-card space-y-3.5 shadow-xs">
                <div className="flex items-center gap-2 pb-2 border-b">
                  <Tag className="h-4 w-4 text-primary" />
                  <div>
                    <h4 className="text-xs font-bold text-foreground">Lead Batch / List Naming & Employee Assignment</h4>
                    <p className="text-[11px] text-muted-foreground">Label this upload so Super Admin and assigned users can view and track leads by batch</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">
                      Lead Batch / List Name <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      placeholder="e.g. Delhi Real Estate Nov 27, Retail Inquiries"
                      value={batchName}
                      onChange={(e) => setBatchName(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">
                      Assign All Leads to Employee
                    </Label>
                    <Select value={assignedTo} onValueChange={setAssignedTo}>
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue placeholder="Select an executive..." />
                      </SelectTrigger>
                      <SelectContent className="max-h-56">
                        <SelectItem value="unassigned">
                          <span className="text-muted-foreground font-medium">Leave Unassigned / Default</span>
                        </SelectItem>
                        {assignableUsers.map((u) => (
                          <SelectItem key={u.id} value={u.id}>
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold">{u.first_name} {u.last_name}</span>
                              <span className="text-[10px] text-muted-foreground">({u.team_name || u.role_name || 'Agent'})</span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            {/* Step 1B: Download Template Banner */}
            <div className="flex items-center justify-between p-4 rounded-xl border bg-slate-50 dark:bg-slate-900/50">
              <div className="space-y-1">
                <h4 className="text-sm font-semibold flex items-center gap-2">
                  <FileCheck className="h-4 w-4 text-emerald-600" />
                  Need the standardized Excel template?
                </h4>
                <p className="text-xs text-muted-foreground">
                  Includes sample row data, required columns, and format validation notes.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadTemplate}
                className="gap-2 text-xs border-emerald-600/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
              >
                <Download className="h-3.5 w-3.5" />
                Download Template (.xlsx)
              </Button>
            </div>

            {/* Step 1C: Drag & Drop Zone */}
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed rounded-2xl p-8 flex flex-col items-center justify-center cursor-pointer hover:border-primary/60 hover:bg-slate-50/50 dark:hover:bg-slate-900/30 transition-all text-center space-y-3"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                <Upload className="h-7 w-7" />
              </div>
              <div>
                <p className="text-sm font-semibold">Click to browse or drag and drop your Excel file</p>
                <p className="text-xs text-muted-foreground mt-1">Supports .xlsx, .xls and .csv files up to 10MB</p>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Preview & Validation Table */}
        {step === 2 && (
          <div className="py-4 space-y-4 flex-1 flex flex-col min-h-0">
            {module === 'leads' && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl border bg-muted/30 text-xs">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="border-primary/40 bg-primary/5 text-primary text-[11px] gap-1 font-mono">
                    <Tag className="h-3 w-3" /> Batch: {batchName.trim() || 'General Upload'}
                  </Badge>
                  <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/5 text-emerald-600 text-[11px] gap-1 font-medium">
                    <Users className="h-3 w-3" /> Assignee: {assignableUsers.find(u => u.id === assignedTo) ? `${assignableUsers.find(u => u.id === assignedTo)?.first_name} ${assignableUsers.find(u => u.id === assignedTo)?.last_name} (${assignableUsers.find(u => u.id === assignedTo)?.team_name || assignableUsers.find(u => u.id === assignedTo)?.role_name})` : 'Unassigned / Current User'}
                  </Badge>
                </div>
                <span className="text-[11px] text-muted-foreground">All valid leads will be tagged with this batch</span>
              </div>
            )}

            {/* Strict Validation Alert Banner for Demos */}
            {(uploadErrorBanner || (module === 'demos' && invalidCount > 0)) && (
              <div className="p-3.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-rose-700 dark:text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    Upload Blocked: {invalidCount} row(s) contain invalid or missing dropdown values.
                  </span>
                </div>
                <p className="text-rose-700/90 dark:text-rose-300/90">
                  {uploadErrorBanner ||
                    'No records will be uploaded until every row matches the exact dropdown options from the template Instructions sheet (Client Type, Technical Person, Status, Sales Agent Name, Source). Please fix the red error rows in your Excel file and re-upload.'}
                </p>
              </div>
            )}

            {/* Stats & Filter Bar */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs">
                <button
                  onClick={() => setFilterView('all')}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-all ${filterView === 'all' ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-muted text-muted-foreground'}`}
                >
                  All ({parsedRows.length})
                </button>
                <button
                  onClick={() => setFilterView('valid')}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-all ${filterView === 'valid' ? 'bg-emerald-600 text-white shadow-sm' : 'bg-muted text-muted-foreground'}`}
                >
                  Valid ({validCount})
                </button>
                <button
                  onClick={() => setFilterView('invalid')}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-all ${filterView === 'invalid' ? 'bg-rose-600 text-white shadow-sm' : 'bg-muted text-muted-foreground'}`}
                >
                  Errors ({invalidCount})
                </button>
              </div>

              {invalidCount > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadErrorReport}
                  className="h-8 gap-1.5 text-xs text-rose-600 dark:text-rose-400"
                >
                  <Download className="h-3 w-3" />
                  Download Error Rows
                </Button>
              )}
            </div>

            {/* Table */}
            <div className="flex-1 overflow-auto rounded-xl border">
              <Table>
                <TableHeader className="sticky top-0 bg-secondary/80 backdrop-blur-sm z-10">
                  <TableRow>
                    <TableHead className="w-16 text-center">Row</TableHead>
                    <TableHead className="w-24">Status</TableHead>
                    <TableHead className="w-64">Validation Notes</TableHead>
                    {columns.map(col => (
                      <TableHead key={col} className="whitespace-nowrap">{col}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="h-32 text-center text-sm text-muted-foreground">
                        No rows matching filter
                      </TableCell>
                    </TableRow>
                  ) : (
                    displayRows.slice(0, 50).map((row, idx) => (
                      <TableRow
                        key={idx}
                        className={row._isValid ? 'hover:bg-emerald-50/30 dark:hover:bg-emerald-950/10' : 'bg-rose-50/40 dark:bg-rose-950/20 hover:bg-rose-50/60'}
                      >
                        <TableCell className="text-center font-mono text-xs text-muted-foreground">
                          {row._rowNumber}
                        </TableCell>
                        <TableCell>
                          {row._isValid ? (
                            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 gap-1 text-[10px]">
                              <CheckCircle2 className="h-3 w-3" />
                              Valid
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950 dark:text-rose-300 gap-1 text-[10px]">
                              <XCircle className="h-3 w-3" />
                              Error
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {row._isValid ? (
                            <span className="text-emerald-600 dark:text-emerald-400">Ready to import</span>
                          ) : (
                            <span className="text-rose-600 dark:text-rose-400 font-medium">
                              {row._errors.join('; ')}
                            </span>
                          )}
                        </TableCell>
                        {columns.map(col => (
                          <TableCell key={col} className="text-xs max-w-[180px] truncate">
                            {row[col] !== undefined && row[col] !== null && String(row[col]) !== '' ? String(row[col]) : '-'}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            {displayRows.length > 50 && (
              <p className="text-[11px] text-muted-foreground text-center">
                Showing first 50 of {displayRows.length} rows in preview
              </p>
            )}
          </div>
        )}

        {/* STEP 3: Results Summary */}
        {step === 3 && importResult && (
          <div className="py-8 space-y-6 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold">Import Completed!</h3>
              <p className="text-xs text-muted-foreground">
                Your Excel file records have been parsed and loaded into the CRM.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-4 max-w-md mx-auto">
              <div className="p-4 rounded-xl border bg-slate-50 dark:bg-slate-900/50">
                <span className="text-xs text-muted-foreground">Total Rows</span>
                <p className="text-2xl font-bold mt-1">{importResult.total}</p>
              </div>
              <div className="p-4 rounded-xl border bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800">
                <span className="text-xs text-emerald-600 font-medium">Imported</span>
                <p className="text-2xl font-bold text-emerald-600 mt-1">{importResult.imported}</p>
              </div>
              <div className="p-4 rounded-xl border bg-rose-50/50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800">
                <span className="text-xs text-rose-600 font-medium">Failed</span>
                <p className="text-2xl font-bold text-rose-600 mt-1">{importResult.failed}</p>
              </div>
            </div>

            {importResult.failed > 0 && importResult.errors && importResult.errors.length > 0 && (
              <div className="max-w-2xl mx-auto rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20 p-4 text-left space-y-2">
                <h5 className="text-xs font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4" /> Reasons {importResult.failed} Record(s) Failed:
                </h5>
                <div className="max-h-40 overflow-y-auto space-y-1.5 text-xs">
                  {importResult.errors.map((e, idx) => (
                    <div key={idx} className="flex items-start gap-2 bg-background p-2 rounded-lg border text-[11px]">
                      <span className="font-mono font-bold text-rose-600 shrink-0">Row {e.row}:</span>
                      <span className="text-muted-foreground flex-1">
                        <strong className="text-foreground">{e.field}</strong> — {e.message}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {importResult.failed > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadErrorReport}
                className="gap-2 text-xs text-rose-600 hover:text-rose-700"
              >
                <Download className="h-3.5 w-3.5" />
                Download Error Report (.xlsx)
              </Button>
            )}
          </div>
        )}

        <DialogFooter className="pt-4 border-t flex items-center justify-between">
          {step === 1 && (
            <Button variant="ghost" size="sm" onClick={handleClose}>
              Cancel
            </Button>
          )}

          {step === 2 && (
            <div className="flex items-center justify-between w-full">
              <Button variant="outline" size="sm" onClick={() => setStep(1)} className="gap-1.5 text-xs">
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Upload
              </Button>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={handleClose}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleExecuteImport}
                  disabled={isUploading || validCount === 0 || (module === 'demos' && invalidCount > 0)}
                  className="gap-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-60"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Importing {validCount} Records...
                    </>
                  ) : module === 'demos' && invalidCount > 0 ? (
                    <>
                      <XCircle className="h-3.5 w-3.5" />
                      Fix {invalidCount} Error Row(s) to Upload
                    </>
                  ) : (
                    <>
                      Import {validCount} Valid Records
                      <ArrowRight className="h-3.5 w-3.5" />
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="w-full flex justify-end">
              <Button size="sm" onClick={handleClose} className="text-xs">
                Done & Close
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

