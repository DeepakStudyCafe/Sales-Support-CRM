"use client";

import React from 'react';
import { CallLogsHub } from '@/components/calling/CallLogsHub';

export default function OutboundCallsPage() {
  return <CallLogsHub initialTab="outbound" />;
}
