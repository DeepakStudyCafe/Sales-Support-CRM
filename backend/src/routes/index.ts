import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';

import authRoutes from './auth.routes';
import usersRoutes from './users.routes';
import rolesRoutes from './roles.routes';
import leadsRoutes from './leads.routes';
import customersRoutes from './customers.routes';
import callsRoutes, { handleWebhook } from './calls.routes';
import ivrRoutes from './ivr.routes';
import ticketsRoutes from './tickets.routes';
import followupsRoutes from './followups.routes';
import taskTrackerRoutes from './taskTracker.routes';
import notificationsRoutes from './notifications.routes';
import reportsRoutes from './reports.routes';
import auditRoutes from './audit.routes';
import settingsRoutes from './settings.routes';
import dashboardRoutes from './dashboard.routes';
import opportunitiesRoutes from './opportunities.routes';
import quotationsRoutes from './quotations.routes';
import campaignsRoutes from './campaigns.routes';
import automationRoutes from './automation.routes';
import teamsRoutes from './teams.routes';
import bulkRoutes from './bulk.routes';
import contact360Routes from './contact360.routes';
import demosRoutes from './demos.routes';
import futureUpdatesRoutes from './futureUpdates.routes';
import allPaymentsRoutes from './allPayments.routes';
import customPaymentLinksRoutes from './customPaymentLinks.routes';
import externalDevicesRoutes from './externalDevices.routes';
import externalUsersRoutes from './externalUsers.routes';
import externalInquiriesRoutes from './externalInquiries.routes';
import publicFeedbackRoutes from './publicFeedback.routes';

const router = Router();

// Public routes
router.use('/auth', authRoutes);

// Public webhook endpoint (authenticated via signature/secret verification inside handleWebhook)
router.post('/calls/webhook', handleWebhook);
router.get('/calls/webhook', handleWebhook);

// Public signed-token endpoint for client 5-star ticket & agent feedback
router.use('/public/ticket-feedback', publicFeedbackRoutes);

// All remaining routes require authentication
router.use(authenticate);

// Core modules
router.use('/dashboard', dashboardRoutes);
router.use('/contact-360', contact360Routes);
router.use('/bulk', bulkRoutes);
router.use('/users', usersRoutes);
router.use('/roles', rolesRoutes);
router.use('/teams', teamsRoutes);
router.use('/leads', leadsRoutes);
router.use('/demos', demosRoutes);
router.use('/future-updates', futureUpdatesRoutes);
router.use('/all-payments', allPaymentsRoutes);
router.use('/custom-payment-links', customPaymentLinksRoutes);
router.use('/external-devices', externalDevicesRoutes);
router.use('/external-users', externalUsersRoutes);
router.use('/external-inquiries', externalInquiriesRoutes);
router.use('/customers', customersRoutes);
router.use('/opportunities', opportunitiesRoutes);
router.use('/quotations', quotationsRoutes);
router.use('/calls', callsRoutes);
router.use('/ivr', ivrRoutes);
router.use('/campaigns', campaignsRoutes);
router.use('/tickets', ticketsRoutes);
router.use('/follow-ups', followupsRoutes);
router.use('/task-tracker', taskTrackerRoutes);
router.use('/notifications', notificationsRoutes);
router.use('/automation', automationRoutes);
router.use('/reports', reportsRoutes);
router.use('/audit', auditRoutes);
router.use('/settings', settingsRoutes);

export default router;

