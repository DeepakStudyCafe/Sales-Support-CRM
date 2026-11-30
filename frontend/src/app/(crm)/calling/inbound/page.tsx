"use client";

import React from 'react';
import { CallLogsHub } from '@/components/calling/CallLogsHub';

export default function InboundCallsPage() {
  return <CallLogsHub initialTab="inbound" />;
}
