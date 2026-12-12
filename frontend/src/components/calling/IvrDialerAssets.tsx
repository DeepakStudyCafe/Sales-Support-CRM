"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import api from '@/services/api';
import { toast } from 'sonner';
import { Users, FileAudio, Plus, RefreshCw } from 'lucide-react';

export function IvrDialerAssets() {
  const [customerLists, setCustomerLists] = useState<any[]>([]);
  const [textTemplates, setTextTemplates] = useState<any[]>([]);
  const [isSyncingLists, setIsSyncingLists] = useState(false);
  const [isSyncingTemplates, setIsSyncingTemplates] = useState(false);

  const [listModalOpen, setListModalOpen] = useState(false);
  const [listForm, setListForm] = useState({ name: '', description: '', contactsText: '' });

  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [tplForm, setTplForm] = useState({
    name: '',
    template_type: 'single',
    language_code: 'en-IN',
    content: '',
  });

  const loadAssets = useCallback(async () => {
    try {
      const [clRes, ttRes] = await Promise.all([
        api.get('/ivr/customer-lists'),
        api.get('/ivr/text-templates'),
      ]);
      setCustomerLists(clRes.data?.data || []);
      setTextTemplates(ttRes.data?.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load dialer customer lists or TTS templates');
    }
  }, []);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  const syncCustomerLists = async () => {
    setIsSyncingLists(true);
    try {
      const res = await api.post('/ivr/customer-lists/sync');
      toast.success(res.data?.message || 'Synced dialer customer lists');
      loadAssets();
    } catch {
      toast.error('Failed to sync customer lists');
    } finally {
      setIsSyncingLists(false);
    }
  };

  const syncTextTemplates = async () => {
    setIsSyncingTemplates(true);
    try {
      const res = await api.post('/ivr/text-templates/sync');
      toast.success(res.data?.message || 'Synced dialer TTS text templates');
      loadAssets();
    } catch {
      toast.error('Failed to sync text templates');
    } finally {
      setIsSyncingTemplates(false);
    }
  };

  const createCustomerList = async () => {
    if (!listForm.name.trim()) {
      toast.error('Customer list name is required');
      return;
    }
    const contacts = listForm.contactsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [phone, name] = line.split(',').map((s) => s.trim());
        return { phone, name: name || '' };
      })
      .filter((c) => c.phone);

    try {
      await api.post('/ivr/customer-lists', {
        name: listForm.name.trim(),
        description: listForm.description.trim(),
        contacts,
      });
      toast.success(`Saved customer list with ${contacts.length} contacts`);
      setListModalOpen(false);
      setListForm({ name: '', description: '', contactsText: '' });
      loadAssets();
    } catch {
      toast.error('Failed to save customer list');
    }
  };

  const createTextTemplate = async () => {
    if (!tplForm.name.trim() || !tplForm.content.trim()) {
      toast.error('Template name and TTS content are required');
      return;
    }
    try {
      await api.post('/ivr/text-templates', tplForm);
      toast.success('TTS text template created');
      setTplModalOpen(false);
      setTplForm({ name: '', template_type: 'single', language_code: 'en-IN', content: '' });
      loadAssets();
    } catch {
      toast.error('Failed to save TTS template');
    }
  };

  return (
    <Card className="border-border shadow-xs">
      <CardHeader className="pb-3 border-b border-border">
        <CardTitle className="text-base font-semibold">IVR Dialer Audiences & TTS Templates</CardTitle>
        <CardDescription className="text-xs">
          Manage reusable outbound dialer customer lists and variable-driven Text-to-Speech (TTS) templates
        </CardDescription>
      </CardHeader>
      <CardContent className="p-4">
        <Tabs defaultValue="customer-lists" className="space-y-4">
          <TabsList className="w-fit max-w-full flex flex-wrap items-center justify-start h-auto gap-1.5 rounded-xl border border-border bg-card p-1.5 shadow-sm [&_[role=tab]]:rounded-lg [&_[role=tab]]:px-3.5 [&_[role=tab]]:py-2 [&_[role=tab]]:text-xs [&_[role=tab]]:font-semibold [&_[role=tab]]:text-muted-foreground [&_[role=tab]:hover]:bg-muted/70 [&_[role=tab]:hover]:text-foreground [&_[role=tab][data-state=active]]:bg-primary [&_[role=tab][data-state=active]]:text-primary-foreground [&_[role=tab][data-state=active]]:shadow-sm [&_[role=tab][data-state=active]_svg]:text-primary-foreground">
            <TabsTrigger value="customer-lists" className="text-xs gap-1.5">
              <Users className="h-3.5 w-3.5" /> Customer Lists ({customerLists.length})
            </TabsTrigger>
            <TabsTrigger value="text-templates" className="text-xs gap-1.5">
              <FileAudio className="h-3.5 w-3.5" /> TTS Text Templates ({textTemplates.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="customer-lists" className="space-y-3">
            <div className="flex items-center justify-end gap-2">
              <Button size="sm" variant="outline" onClick={syncCustomerLists} disabled={isSyncingLists} className="gap-1.5 text-xs">
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncingLists ? 'animate-spin' : ''}`} /> Sync from IVR
              </Button>
              <Button size="sm" onClick={() => setListModalOpen(true)} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                <Plus className="h-3.5 w-3.5" /> Add Customer List
              </Button>
            </div>
            <div className="border border-border rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground">
                    <th className="p-3 font-semibold">List Name</th>
                    <th className="p-3 font-semibold">Description</th>
                    <th className="p-3 font-semibold">Contacts</th>
                    <th className="p-3 font-semibold">Provider List ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {customerLists.length === 0 ? (
                    <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No dialer customer lists yet.</td></tr>
                  ) : (
                    customerLists.map((cl) => (
                      <tr key={cl.id}>
                        <td className="p-3 font-semibold">{cl.name}</td>
                        <td className="p-3 text-muted-foreground">{cl.description || '-'}</td>
                        <td className="p-3 font-mono font-semibold">{cl.contact_count ?? 0}</td>
                        <td className="p-3 font-mono text-muted-foreground">{cl.external_list_id || 'Local'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent value="text-templates" className="space-y-3">
            <div className="flex items-center justify-end gap-2">
              <Button size="sm" variant="outline" onClick={syncTextTemplates} disabled={isSyncingTemplates} className="gap-1.5 text-xs">
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncingTemplates ? 'animate-spin' : ''}`} /> Sync Templates
              </Button>
              <Button size="sm" onClick={() => setTplModalOpen(true)} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                <Plus className="h-3.5 w-3.5" /> New Text Template
              </Button>
            </div>
            <div className="border border-border rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground">
                    <th className="p-3 font-semibold">Template Name</th>
                    <th className="p-3 font-semibold">Type / Lang</th>
                    <th className="p-3 font-semibold">Script Content</th>
                    <th className="p-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {textTemplates.length === 0 ? (
                    <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No text templates yet.</td></tr>
                  ) : (
                    textTemplates.map((t) => (
                      <tr key={t.id}>
                        <td className="p-3 font-semibold">{t.name}</td>
                        <td className="p-3">
                          <Badge variant="outline" className="text-[10px] mr-1 capitalize">{t.template_type}</Badge>
                          <span className="font-mono text-[11px] text-muted-foreground">{t.language_code}</span>
                        </td>
                        <td className="p-3 max-w-md truncate text-muted-foreground">{t.content}</td>
                        <td className="p-3">
                          <Badge variant="secondary" className="text-[10px]">{t.status || 'Approved'}</Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>

      {/* Customer List Modal */}
      <Dialog open={listModalOpen} onOpenChange={setListModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Create Dialer Customer List</DialogTitle></DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div>
              <Label className="text-xs">List Name *</Label>
              <Input value={listForm.name} onChange={(e) => setListForm({ ...listForm, name: e.target.value })} placeholder="Renewal Prospects Q4" />
            </div>
            <div>
              <Label className="text-xs">Description</Label>
              <Input value={listForm.description} onChange={(e) => setListForm({ ...listForm, description: e.target.value })} />
            </div>
            <div>
              <Label className="text-xs">Contacts (one per line: phone,name)</Label>
              <Textarea rows={4} value={listForm.contactsText} onChange={(e) => setListForm({ ...listForm, contactsText: e.target.value })} placeholder={'9876543210,Rohan Sharma\n9812345678,Priya Nair'} className="font-mono" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setListModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={createCustomerList}>Create List</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Text Template Modal */}
      <Dialog open={tplModalOpen} onOpenChange={setTplModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>New Dialer TTS Text Template</DialogTitle></DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div>
              <Label className="text-xs">Template Name *</Label>
              <Input value={tplForm.name} onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })} placeholder="Payment Reminder Hindi" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Mode</Label>
                <Select value={tplForm.template_type} onValueChange={(v) => setTplForm({ ...tplForm, template_type: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="single">Single Prompt</SelectItem>
                    <SelectItem value="dual">Dual Language / Part</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Language</Label>
                <Select value={tplForm.language_code} onValueChange={(v) => setTplForm({ ...tplForm, language_code: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="en-IN">English (India)</SelectItem>
                    <SelectItem value="hi-IN">Hindi (India)</SelectItem>
                    <SelectItem value="en-US">English (US)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs">TTS Script (supports #name#, #amount#, #date#)</Label>
              <Textarea rows={4} value={tplForm.content} onChange={(e) => setTplForm({ ...tplForm, content: e.target.value })} placeholder="Hello #name#, this is a gentle reminder for #amount# due on #date#." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setTplModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={createTextTemplate}>Save Template</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
