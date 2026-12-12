"use client";

import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';

interface CopyableContactProps {
  phone?: string | null;
  email?: string | null;
  emailMaxWidthClass?: string;
}

export function CopyableContact({
  phone,
  email,
  emailMaxWidthClass = 'max-w-[125px]',
}: CopyableContactProps) {
  const [copiedKey, setCopiedKey] = useState<'phone' | 'email' | null>(null);

  const handleCopy = async (e: React.MouseEvent, value: string, type: 'phone' | 'email') => {
    e.stopPropagation();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(type);
    toast.success(`${type === 'phone' ? 'Phone' : 'Email'} copied`);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === type ? null : prev));
    }, 1500);
  };

  return (
    <div className="flex flex-col gap-1 text-xs whitespace-nowrap">
      <div className="flex items-center gap-1">
        <span className="font-mono text-foreground">{phone || '-'}</span>
        {phone && (
          <button
            type="button"
            onClick={(e) => handleCopy(e, phone, 'phone')}
            title="Copy phone number"
            className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            {copiedKey === 'phone' ? (
              <Check className="h-3 w-3 text-emerald-600" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
          </button>
        )}
      </div>
      <div className="flex items-center gap-1">
        <span
          className={`text-muted-foreground truncate inline-block ${emailMaxWidthClass}`}
          title={email || undefined}
        >
          {email || '-'}
        </span>
        {email && (
          <button
            type="button"
            onClick={(e) => handleCopy(e, email, 'email')}
            title="Copy email address"
            className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            {copiedKey === 'email' ? (
              <Check className="h-3 w-3 text-emerald-600" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
