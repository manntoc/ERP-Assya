<?php

use App\Domains\CAL\Controllers\CalendarController;
use App\Domains\CAL\Controllers\InpatientCareController;
use App\Domains\CAL\Controllers\VetClinicalController;
use App\Domains\CRM\Controllers\CustomerController;
use App\Domains\CRM\Controllers\OwnerPortalController;
use App\Domains\FIN\Controllers\FinanceController;
use App\Domains\IAM\Controllers\AuthIamController;
use App\Domains\INT\Controllers\DashboardReportController;
use App\Domains\INV\Controllers\ProductInventoryController;
use App\Domains\LOC\Controllers\LocationQueueController;
use App\Domains\PRM\Controllers\PromotionController;
use App\Domains\SVC\Controllers\ServiceController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    Route::post('/auth/login', [AuthIamController::class, 'login'])->middleware('throttle:auth-login');
    Route::post('/auth/refresh', [AuthIamController::class, 'refresh'])->middleware('throttle:auth-login');
    Route::get('/public/self-register/{slug}', [CustomerController::class, 'publicSelfRegisterShow'])->middleware('throttle:public-portal');
    Route::post('/public/self-register/{slug}/check-phone', [CustomerController::class, 'publicSelfRegisterCheckPhone'])->middleware('throttle:public-portal');
    Route::post('/public/self-register/{slug}', [CustomerController::class, 'publicSelfRegisterSubmit'])->middleware('throttle:public-portal');
    Route::get('/public/online-booking/{slug}', [CalendarController::class, 'publicBookingShow'])->middleware('throttle:public-portal');
    Route::post('/public/online-booking/{slug}/verify-owner', [CalendarController::class, 'publicBookingVerifyOwner'])->middleware('throttle:public-portal');
    Route::post('/public/online-booking/{slug}', [CalendarController::class, 'publicBookingSubmit'])->middleware('throttle:public-portal');
    Route::get('/public/owner-portal/{slug}', [OwnerPortalController::class, 'portalInfo'])->middleware('throttle:public-portal');
    Route::post('/public/owner-portal/{slug}/auth', [OwnerPortalController::class, 'authenticateOwner'])->middleware('throttle:public-portal');
    Route::get('/public/owner-portal/{slug}/dashboard', [OwnerPortalController::class, 'ownerDashboard'])->middleware('throttle:public-portal');
    Route::post('/public/webhooks/whatsapp/{tenantCode}', [CalendarController::class, 'inboundWhatsAppWebhook'])->middleware('throttle:public-portal');

    Route::middleware('jwt.auth')->group(function () {
        Route::get('/auth/me', [AuthIamController::class, 'me']);
        Route::post('/auth/logout', [AuthIamController::class, 'logout']);
        Route::post('/auth/change-password', [AuthIamController::class, 'changePassword']);
        Route::get('/clinic-branding', [AuthIamController::class, 'clinicBranding']);
        Route::put('/clinic-branding', [AuthIamController::class, 'updateClinicBranding'])->middleware('rbac:LOC,branch,UPDATE');

        // IAM, Staff, Leaves, Timesheets & Security Groups
        Route::get('/iam/access-control', [AuthIamController::class, 'getAccessControl'])->middleware('rbac:IAM,access_control,READ');
        Route::put('/iam/access-control', [AuthIamController::class, 'updateAccessControl'])->middleware('rbac:IAM,access_control,CONFIGURE');
        Route::post('/iam/security-groups', [AuthIamController::class, 'storeSecurityGroup'])->middleware('rbac:IAM,security_group,CREATE');
        Route::put('/iam/security-groups/{groupId}/permissions', [AuthIamController::class, 'updateSecurityGroupPermissions'])->middleware('rbac:IAM,security_group,CONFIGURE');
        Route::delete('/iam/security-groups/{groupId}', [AuthIamController::class, 'destroySecurityGroup'])->middleware('rbac:IAM,security_group,DELETE');
        Route::get('/audit-logs', [AuthIamController::class, 'auditLogs'])->middleware('rbac:IAM,audit_log,READ');
        Route::get('/audit-logs/export', [AuthIamController::class, 'exportAuditLogsCsv'])->middleware('rbac:IAM,audit_log,EXPORT');
        Route::get('/system/backup-export', [DashboardReportController::class, 'exportTenantBackup'])->middleware('rbac:IAM,backup,EXPORT');

        Route::get('/staff', [AuthIamController::class, 'staffIndex'])->middleware('rbac:IAM,staff,READ');
        Route::post('/staff', [AuthIamController::class, 'staffStore'])->middleware('rbac:IAM,staff,CREATE');
        Route::get('/staff/leaves', [AuthIamController::class, 'leaveRequests']);
        Route::post('/staff/leaves', [AuthIamController::class, 'storeLeaveRequest']);
        Route::post('/staff/leaves/{leaveId}/decision', [AuthIamController::class, 'decideLeaveRequest'])->middleware('rbac:IAM,leave,APPROVE');
        Route::get('/staff/leave-balances', [AuthIamController::class, 'leaveBalances']);
        Route::put('/staff/leave-balances', [AuthIamController::class, 'upsertLeaveBalance'])->middleware('rbac:IAM,leave,APPROVE');
        Route::get('/staff/reviews', [AuthIamController::class, 'annualReviews']);
        Route::post('/staff/reviews', [AuthIamController::class, 'storeAnnualReview'])->middleware('rbac:IAM,staff,UPDATE');
        Route::delete('/staff/reviews/{reviewId}', [AuthIamController::class, 'destroyAnnualReview'])->middleware('rbac:IAM,staff,DELETE');

        Route::put('/staff/{staffId}', [AuthIamController::class, 'staffUpdate'])->middleware('rbac:IAM,staff,UPDATE');
        Route::put('/staff/{staffId}/access', [AuthIamController::class, 'updateStaffAccess'])->middleware('rbac:IAM,staff,CONFIGURE');
        Route::post('/staff/{staffId}/account', [AuthIamController::class, 'createStaffAccount'])->middleware('rbac:IAM,staff,CONFIGURE');
        Route::post('/staff/{staffId}/reset-password', [AuthIamController::class, 'resetStaffPassword'])->middleware('rbac:IAM,staff,UPDATE');
        Route::delete('/staff/{staffId}', [AuthIamController::class, 'staffDestroy'])->middleware('rbac:IAM,staff,DELETE');

        Route::get('/timesheets', [AuthIamController::class, 'timesheets']);
        Route::post('/timesheets/{timesheetId}/decision', [AuthIamController::class, 'decideTimesheet'])->middleware('rbac:IAM,timesheet,APPROVE');
        Route::get('/timesheets/qr-token', [AuthIamController::class, 'generateQrToken'])->middleware('rbac:LOC,kiosk,READ');
        Route::post('/timesheets/scan', [AuthIamController::class, 'scanQrTimesheet']);

        // Locations, Facilities, Closed Dates, Static Data & Queue Board
        Route::get('/locations', [LocationQueueController::class, 'locations']);
        Route::post('/locations', [LocationQueueController::class, 'storeLocation'])->middleware('rbac:LOC,branch,CREATE');
        Route::put('/locations/{locationId}', [LocationQueueController::class, 'updateLocation'])->middleware('rbac:LOC,branch,UPDATE');
        Route::delete('/locations/{locationId}', [LocationQueueController::class, 'destroyLocation'])->middleware('rbac:LOC,branch,DELETE');

        Route::get('/facilities', [LocationQueueController::class, 'facilities']);
        Route::post('/facilities', [LocationQueueController::class, 'storeFacility'])->middleware('rbac:LOC,branch,CREATE');
        Route::put('/facilities/{facilityId}', [LocationQueueController::class, 'updateFacility'])->middleware('rbac:LOC,branch,UPDATE');
        Route::delete('/facilities/{facilityId}', [LocationQueueController::class, 'destroyFacility'])->middleware('rbac:LOC,branch,DELETE');

        Route::get('/closed-dates', [LocationQueueController::class, 'closedDates']);
        Route::post('/closed-dates', [LocationQueueController::class, 'storeClosedDate'])->middleware('rbac:LOC,branch,CREATE');
        Route::delete('/closed-dates/{closedDateId}', [LocationQueueController::class, 'destroyClosedDate'])->middleware('rbac:LOC,branch,DELETE');

        Route::get('/static-data', [LocationQueueController::class, 'staticData']);
        Route::post('/static-data', [LocationQueueController::class, 'storeStaticData']);
        Route::delete('/static-data/{staticId}', [LocationQueueController::class, 'destroyStaticData']);

        Route::get('/queue/board', [LocationQueueController::class, 'queueBoard'])->middleware('rbac:LOC,queue,READ');
        Route::get('/queue/configs', [LocationQueueController::class, 'queueConfigs']);
        Route::put('/queue/configs', [LocationQueueController::class, 'upsertQueueConfig'])->middleware('rbac:LOC,branch,UPDATE');
        Route::post('/queue/tokens', [LocationQueueController::class, 'issueToken'])->middleware('rbac:LOC,queue,UPDATE');
        Route::post('/queue/tokens/{tokenId}/transition', [LocationQueueController::class, 'transitionToken'])->middleware('rbac:LOC,queue,UPDATE');

        // CRM: Customers, Groups, Sub-Accounts, Reminders, Merge
        Route::get('/customer-groups', [CustomerController::class, 'groups']);
        Route::post('/customer-groups', [CustomerController::class, 'storeGroup']);
        Route::get('/customer-templates', [CustomerController::class, 'templates']);
        Route::post('/customer-templates', [CustomerController::class, 'storeTemplate'])->middleware('rbac:CRM,customer,UPDATE');
        Route::delete('/customer-templates/{templateId}', [CustomerController::class, 'destroyTemplate'])->middleware('rbac:CRM,customer,DELETE');
        Route::get('/customers', [CustomerController::class, 'index'])->middleware('rbac:CRM,customer,READ');
        Route::post('/customers', [CustomerController::class, 'store'])->middleware('rbac:CRM,customer,CREATE');
        Route::put('/customers/{customerId}', [CustomerController::class, 'update'])->middleware('rbac:CRM,customer,UPDATE');
        Route::delete('/customers/{customerId}', [CustomerController::class, 'destroy'])->middleware('rbac:CRM,customer,DELETE');
        Route::post('/customers/bulk-delete', [CustomerController::class, 'bulkDelete'])->middleware('rbac:CRM,customer,DELETE');
        Route::post('/customers/{customerId}/sub-accounts', [CustomerController::class, 'storeSubAccount'])->middleware('rbac:CRM,customer,UPDATE');
        Route::delete('/customers/{customerId}/sub-accounts/{subAccountId}', [CustomerController::class, 'destroySubAccount'])->middleware('rbac:CRM,customer,UPDATE');
        Route::post('/customers/{customerId}/portal-access', [OwnerPortalController::class, 'issueCustomerPortalAccess'])->middleware('rbac:CRM,customer,UPDATE');
        Route::get('/patients/{subAccountId}/vaccinations', [VetClinicalController::class, 'vaccinations'])->middleware('rbac:CRM,customer,READ');
        Route::post('/patients/{subAccountId}/vaccinations', [VetClinicalController::class, 'storeVaccination'])->middleware('rbac:SVC,clinical_note,CREATE');
        Route::delete('/patients/{subAccountId}/vaccinations/{vaccinationId}', [VetClinicalController::class, 'destroyVaccination'])->middleware('rbac:SVC,clinical_note,CREATE');
        Route::get('/patients/{subAccountId}/attachments', [VetClinicalController::class, 'attachments'])->middleware('rbac:CRM,customer,READ');
        Route::post('/patients/{subAccountId}/attachments', [VetClinicalController::class, 'storeAttachment'])->middleware('rbac:SVC,clinical_note,CREATE');
        Route::delete('/patients/{subAccountId}/attachments/{attachmentId}', [VetClinicalController::class, 'destroyAttachment'])->middleware('rbac:SVC,clinical_note,CREATE');
        Route::post('/customers/{customerId}/reminders', [CustomerController::class, 'storeReminder'])->middleware('rbac:CRM,customer,UPDATE');
        Route::get('/customers/{customerId}/credit-ledger', [CustomerController::class, 'creditLedger'])->middleware('rbac:CRM,customer,READ');
        Route::post('/customers/{customerId}/credit-topup', [CustomerController::class, 'topUpCredit'])->middleware('rbac:CRM,customer,UPDATE');
        Route::get('/customers/{customerId}/field-values', [CustomerController::class, 'fieldValues'])->middleware('rbac:CRM,customer,READ');
        Route::put('/customers/{customerId}/field-values', [CustomerController::class, 'saveFieldValues'])->middleware('rbac:CRM,customer,UPDATE');
        Route::get('/customers/merge-preview', [CustomerController::class, 'mergePreview'])->middleware('rbac:CRM,customer,READ');
        Route::post('/customers/merge', [CustomerController::class, 'merge'])->middleware('rbac:CRM,customer_merge,APPROVE');
        Route::post('/customers/scan-card', [CustomerController::class, 'scanCard'])->middleware('rbac:CRM,customer,CREATE');
        Route::get('/self-registrations', [CustomerController::class, 'selfRegistrations'])->middleware('rbac:CRM,customer,READ');
        Route::put('/self-registrations/config', [CustomerController::class, 'updateSelfRegistrationConfig'])->middleware('rbac:CRM,customer,UPDATE');
        Route::post('/self-registrations/{submissionId}/decision', [CustomerController::class, 'decideSelfRegistration'])->middleware('rbac:CRM,customer,APPROVE');

        // Services, Categories Tree, Policies, Treatment Plans & Settings
        Route::get('/services', [ServiceController::class, 'index']);
        Route::post('/services', [ServiceController::class, 'store'])->middleware('rbac:SVC,catalog,CREATE');
        Route::put('/services/{serviceId}', [ServiceController::class, 'update'])->middleware('rbac:SVC,catalog,UPDATE');
        Route::delete('/services/{serviceId}', [ServiceController::class, 'destroy'])->middleware('rbac:SVC,catalog,DELETE');
        Route::get('/service-categories', [ServiceController::class, 'categories']);
        Route::post('/service-categories', [ServiceController::class, 'storeCategory'])->middleware('rbac:SVC,catalog,CREATE');
        Route::delete('/service-categories/{categoryId}', [ServiceController::class, 'destroyCategory'])->middleware('rbac:SVC,catalog,DELETE');
        Route::get('/service-locations', [ServiceController::class, 'serviceLocations']);
        Route::put('/service-locations', [ServiceController::class, 'upsertServiceLocation'])->middleware('rbac:SVC,catalog,UPDATE');
        Route::delete('/service-locations/{id}', [ServiceController::class, 'destroyServiceLocation'])->middleware('rbac:SVC,catalog,DELETE');
        Route::get('/service-templates', [ServiceController::class, 'serviceTemplates']);
        Route::post('/service-templates', [ServiceController::class, 'storeServiceTemplate'])->middleware('rbac:SVC,catalog,CREATE');
        Route::delete('/service-templates/{templateId}', [ServiceController::class, 'destroyServiceTemplate'])->middleware('rbac:SVC,catalog,DELETE');
        Route::get('/service-policies', [ServiceController::class, 'policies']);
        Route::post('/service-policies', [ServiceController::class, 'storePolicy'])->middleware('rbac:SVC,catalog,CREATE');
        Route::delete('/service-policies/{policyId}', [ServiceController::class, 'destroyPolicy'])->middleware('rbac:SVC,catalog,DELETE');
        Route::get('/treatment-plans', [ServiceController::class, 'treatmentPlans']);
        Route::post('/treatment-plans', [ServiceController::class, 'storeTreatmentPlan'])->middleware('rbac:SVC,catalog,CREATE');
        Route::post('/treatment-plans/{planId}/items', [ServiceController::class, 'addTreatmentPlanItem'])->middleware('rbac:SVC,catalog,CREATE');
        Route::delete('/treatment-plans/{planId}/items/{itemId}', [ServiceController::class, 'destroyTreatmentPlanItem'])->middleware('rbac:SVC,catalog,DELETE');
        Route::delete('/treatment-plans/{planId}', [ServiceController::class, 'destroyTreatmentPlan'])->middleware('rbac:SVC,catalog,DELETE');
        Route::get('/service-settings', [ServiceController::class, 'settings']);
        Route::put('/service-settings', [ServiceController::class, 'updateSettings'])->middleware('rbac:SVC,catalog,CONFIGURE');
        Route::get('/service-subscriptions', [ServiceController::class, 'subscriptions']);
        Route::post('/service-subscriptions', [ServiceController::class, 'storeSubscription'])->middleware('rbac:SVC,catalog,CREATE');
        Route::delete('/service-subscriptions/{subscriptionId}', [ServiceController::class, 'destroySubscription'])->middleware('rbac:SVC,catalog,DELETE');
        Route::get('/customer-service-subscriptions', [ServiceController::class, 'customerSubscriptions']);
        Route::post('/customer-service-subscriptions', [ServiceController::class, 'enrollCustomerSubscription']);
        Route::post('/customer-service-subscriptions/{subId}/consume', [ServiceController::class, 'consumeCustomerSubscriptionSession']);
        Route::post('/customer-service-subscriptions/{subId}/renew', [ServiceController::class, 'renewCustomerSubscription']);
        Route::delete('/customer-service-subscriptions/{subId}', [ServiceController::class, 'cancelCustomerSubscription']);

        // Inventory, Suppliers, Bundles, Volume Pricing, Restock, Batches & Prescriptions
        Route::get('/products', [ProductInventoryController::class, 'index'])->middleware('rbac:INV,product,READ');
        Route::post('/products/bulk-update', [ProductInventoryController::class, 'bulkUpdate'])->middleware('rbac:INV,product,UPDATE');
        Route::get('/products/{productId}', [ProductInventoryController::class, 'show'])->middleware('rbac:INV,product,READ');
        Route::post('/products', [ProductInventoryController::class, 'store'])->middleware('rbac:INV,product,CREATE');
        Route::put('/products/{productId}', [ProductInventoryController::class, 'update'])->middleware('rbac:INV,product,UPDATE');
        Route::post('/products/{productId}/generate-variants', [ProductInventoryController::class, 'generateVariants'])->middleware('rbac:INV,product,CREATE');
        Route::post('/products/{productId}/adjust-stock', [ProductInventoryController::class, 'adjustStock'])->middleware(['rbac:INV,product,UPDATE', 'idempotent']);
        Route::post('/products/{productId}/split-stock', [ProductInventoryController::class, 'splitStock'])->middleware(['rbac:INV,product,UPDATE', 'idempotent']);
        Route::get('/products/{productId}/price-rules', [ProductInventoryController::class, 'priceRules'])->middleware('rbac:INV,product,READ');
        Route::post('/products/{productId}/price-rules', [ProductInventoryController::class, 'storePriceRule'])->middleware('rbac:INV,product,UPDATE');
        Route::delete('/products/{productId}/price-rules/{ruleId}', [ProductInventoryController::class, 'destroyPriceRule'])->middleware('rbac:INV,product,UPDATE');
        Route::delete('/products/{productId}', [ProductInventoryController::class, 'destroy'])->middleware('rbac:INV,product,DELETE');
        Route::post('/products/{productId}/cost-reveal', [ProductInventoryController::class, 'revealCost'])->middleware('rbac:INV,cost_price,READ');

        Route::get('/product-categories', [ProductInventoryController::class, 'categories']);
        Route::post('/product-categories', [ProductInventoryController::class, 'storeCategory'])->middleware('rbac:INV,product,CREATE');
        Route::delete('/product-categories/{categoryId}', [ProductInventoryController::class, 'destroyCategory'])->middleware('rbac:INV,product,DELETE');

        Route::get('/delivery-agents', [ProductInventoryController::class, 'deliveryAgents']);
        Route::post('/delivery-agents', [ProductInventoryController::class, 'storeDeliveryAgent'])->middleware('rbac:INV,product,CREATE');
        Route::delete('/delivery-agents/{agentId}', [ProductInventoryController::class, 'destroyDeliveryAgent'])->middleware('rbac:INV,product,DELETE');

        Route::get('/suppliers', [ProductInventoryController::class, 'suppliers']);
        Route::post('/suppliers', [ProductInventoryController::class, 'storeSupplier']);
        Route::put('/suppliers/{supplierId}', [ProductInventoryController::class, 'updateSupplier']);
        Route::delete('/suppliers/{supplierId}', [ProductInventoryController::class, 'destroySupplier']);

        Route::get('/product-bundles', [ProductInventoryController::class, 'bundles']);
        Route::post('/product-bundles', [ProductInventoryController::class, 'storeBundle']);
        Route::put('/product-bundles/{bundleId}', [ProductInventoryController::class, 'updateBundle']);
        Route::delete('/product-bundles/{bundleId}', [ProductInventoryController::class, 'destroyBundle']);

        Route::get('/volume-pricing', [ProductInventoryController::class, 'volumePricing']);
        Route::post('/volume-pricing', [ProductInventoryController::class, 'storeVolumePricing']);
        Route::put('/volume-pricing/{ruleId}', [ProductInventoryController::class, 'updateVolumePricing']);
        Route::delete('/volume-pricing/{ruleId}', [ProductInventoryController::class, 'destroyVolumePricing']);

        Route::get('/restock-orders', [ProductInventoryController::class, 'restockOrders']);
        Route::get('/restock-suggestions', [ProductInventoryController::class, 'restockSuggestions']);
        Route::get('/restock-orders/{restockId}', [ProductInventoryController::class, 'showRestockOrder']);
        Route::post('/restock-orders', [ProductInventoryController::class, 'storeRestockOrder']);
        Route::put('/restock-orders/{restockId}', [ProductInventoryController::class, 'updateRestockOrder']);
        Route::post('/restock-orders/{restockId}/receive', [ProductInventoryController::class, 'receiveRestock'])->middleware(['rbac:INV,restock,APPROVE', 'idempotent']);
        Route::get('/product-batches', [ProductInventoryController::class, 'batches']);
        Route::get('/stock-ledger', [ProductInventoryController::class, 'stockLedger']);
        Route::get('/product-notes', [ProductInventoryController::class, 'notes']);
        Route::post('/product-notes', [ProductInventoryController::class, 'storeNote']);
        Route::get('/product-settings', [ProductInventoryController::class, 'productSettings']);
        Route::put('/product-settings', [ProductInventoryController::class, 'updateProductSettings']);

        Route::get('/stock-opnames', [ProductInventoryController::class, 'stockOpnames'])->middleware('rbac:INV,product,READ');
        Route::post('/stock-opnames', [ProductInventoryController::class, 'storeStockOpname'])->middleware('rbac:INV,product,UPDATE');
        Route::put('/stock-opnames/{opnameId}/counts', [ProductInventoryController::class, 'updateStockOpnameCounts'])->middleware('rbac:INV,product,UPDATE');
        Route::post('/stock-opnames/{opnameId}/finalize', [ProductInventoryController::class, 'finalizeStockOpname'])->middleware(['rbac:INV,product,UPDATE', 'idempotent']);

        Route::get('/stock-transfers', [ProductInventoryController::class, 'stockTransfers'])->middleware('rbac:INV,product,READ');
        Route::post('/stock-transfers', [ProductInventoryController::class, 'storeStockTransfer'])->middleware('rbac:INV,product,UPDATE');
        Route::post('/stock-transfers/{transferId}/transition', [ProductInventoryController::class, 'transitionStockTransfer'])->middleware(['rbac:INV,product,UPDATE', 'idempotent']);

        Route::get('/prescriptions', [ProductInventoryController::class, 'prescriptions']);
        Route::post('/prescriptions', [ProductInventoryController::class, 'storePrescription']);
        Route::post('/prescriptions/{prescriptionId}/sign-and-dispense', [ProductInventoryController::class, 'signAndDispensePrescription'])->middleware('rbac:INV,prescription,APPROVE');

        // Promotions
        Route::get('/promotions/discounts', [PromotionController::class, 'discounts']);
        Route::post('/promotions/discounts', [PromotionController::class, 'storeDiscount']);
        Route::delete('/promotions/discounts/{discountId}', [PromotionController::class, 'destroyDiscount']);
        Route::get('/promotions/package-policies', [PromotionController::class, 'packagePolicies']);
        Route::post('/promotions/package-policies', [PromotionController::class, 'storePackagePolicy']);
        Route::delete('/promotions/package-policies/{policyId}', [PromotionController::class, 'destroyPackagePolicy']);
        Route::get('/promotions/packages', [PromotionController::class, 'packages']);
        Route::post('/promotions/packages', [PromotionController::class, 'storePackage']);
        Route::delete('/promotions/packages/{packageId}', [PromotionController::class, 'destroyPackage']);
        Route::get('/promotions/customer-packages', [PromotionController::class, 'customerPackages']);
        Route::post('/promotions/customer-packages', [PromotionController::class, 'enrollCustomerPackage']);
        Route::post('/promotions/customer-packages/{customerPackageId}/redeem', [PromotionController::class, 'redeemCustomerPackage']);
        Route::get('/promotions/partners', [PromotionController::class, 'partners']);
        Route::post('/promotions/partners', [PromotionController::class, 'storePartner']);
        Route::delete('/promotions/partners/{partnerId}', [PromotionController::class, 'destroyPartner']);
        Route::get('/promotions/articles', [PromotionController::class, 'articles']);
        Route::post('/promotions/articles', [PromotionController::class, 'storeArticle']);
        Route::get('/promotions/settings', [PromotionController::class, 'settings']);
        Route::put('/promotions/settings', [PromotionController::class, 'updateSettings']);

        // Calendar, Waitlist, SOAP Notes & Message Hub
        Route::get('/appointments', [CalendarController::class, 'index'])->middleware('rbac:CAL,appointment,READ');
        Route::get('/appointments/{appointmentId}/overview', [CalendarController::class, 'bookingOverview'])->middleware('rbac:CAL,appointment,READ');
        Route::put('/appointments/{appointmentId}/overview', [CalendarController::class, 'updateBookingOverview'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/services', [CalendarController::class, 'addBookingService'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::delete('/appointments/{appointmentId}/services/{rowId}', [CalendarController::class, 'removeBookingService'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/cart-items', [CalendarController::class, 'addBookingCartItem'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::delete('/appointments/{appointmentId}/cart-items/{itemId}', [CalendarController::class, 'removeBookingCartItem'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/vitals', [CalendarController::class, 'storeBookingVital'])->middleware('rbac:SVC,clinical_note,CREATE');
        Route::post('/appointments/{appointmentId}/vitals/bulk', [CalendarController::class, 'storeBookingVitalsBulk'])->middleware('rbac:SVC,clinical_note,CREATE');
        Route::post('/appointments/{appointmentId}/letters', [CalendarController::class, 'storeBookingLetter'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/letters/{letterId}/sign', [CalendarController::class, 'signBookingLetter'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::get('/appointments/{appointmentId}/inpatient-logs', [VetClinicalController::class, 'inpatientLogs'])->middleware('rbac:CAL,appointment,READ');
        Route::post('/appointments/{appointmentId}/inpatient-logs', [VetClinicalController::class, 'storeInpatientLog'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::patch('/appointments/{appointmentId}/inpatient-logs/{logId}', [VetClinicalController::class, 'updateInpatientLog'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::delete('/appointments/{appointmentId}/inpatient-logs/{logId}', [VetClinicalController::class, 'destroyInpatientLog'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/transfer-cage', [VetClinicalController::class, 'transferCage'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/accrue-cage-charges', [VetClinicalController::class, 'accrueCageCharges'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::get('/appointments/{appointmentId}/standing-orders', [InpatientCareController::class, 'standingOrders'])->middleware('rbac:CAL,appointment,READ');
        Route::post('/appointments/{appointmentId}/standing-orders', [InpatientCareController::class, 'storeStandingOrder'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/standing-orders/{orderId}/stop', [InpatientCareController::class, 'stopStandingOrder'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::get('/appointments/{appointmentId}/shift-handovers', [InpatientCareController::class, 'shiftHandovers'])->middleware('rbac:CAL,appointment,READ');
        Route::post('/appointments/{appointmentId}/shift-handovers', [InpatientCareController::class, 'storeShiftHandover'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/shift-handovers/{handoverId}/ack', [InpatientCareController::class, 'acknowledgeShiftHandover'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::get('/appointments/{appointmentId}/daily-reports', [InpatientCareController::class, 'dailyReports'])->middleware('rbac:CAL,appointment,READ');
        Route::post('/appointments/{appointmentId}/daily-reports', [InpatientCareController::class, 'storeDailyReport'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::get('/appointments/{appointmentId}/discharge-package', [InpatientCareController::class, 'dischargePackage'])->middleware('rbac:CAL,appointment,READ');
        Route::post('/appointments/{appointmentId}/discharge-package', [InpatientCareController::class, 'executeDischargePackage'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::get('/inpatient/ward-board', [VetClinicalController::class, 'wardBoard'])->middleware('rbac:CAL,appointment,READ');
        Route::get('/inpatient/nurse-station', [InpatientCareController::class, 'nurseStation'])->middleware('rbac:CAL,appointment,READ');
        Route::post('/inpatient/cages/{facilityId}/sterilize', [VetClinicalController::class, 'sterilizeCage'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/inpatient/accrue-daily-charges', [VetClinicalController::class, 'accrueAllDailyCageCharges'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/switch-patient', [CalendarController::class, 'switchBookingPatient'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments/{appointmentId}/export-email', [CalendarController::class, 'exportBookingEmail'])->middleware('rbac:CAL,appointment,READ');
        Route::get('/patient-queue', [CalendarController::class, 'patientQueue'])->middleware('rbac:CAL,appointment,READ');
        Route::post('/patient-queue/{appointmentId}/transition', [CalendarController::class, 'transitionPatientQueue'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::post('/appointments', [CalendarController::class, 'store'])->middleware('rbac:CAL,appointment,CREATE');
        Route::put('/appointments/{appointmentId}', [CalendarController::class, 'update'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::patch('/appointments/{appointmentId}/status', [CalendarController::class, 'updateStatus'])->middleware('rbac:CAL,appointment,UPDATE');
        Route::delete('/appointments/{appointmentId}', [CalendarController::class, 'destroy'])->middleware('rbac:CAL,appointment,DELETE');

        Route::get('/waitlist', [CalendarController::class, 'waitlist']);
        Route::post('/waitlist', [CalendarController::class, 'storeWaitlist']);
        Route::post('/waitlist/{waitlistId}/convert', [CalendarController::class, 'convertWaitlist'])->middleware('rbac:CAL,appointment,CREATE');
        Route::delete('/waitlist/{waitlistId}', [CalendarController::class, 'destroyWaitlist']);

        Route::get('/clinical-notes', [CalendarController::class, 'clinicalNotes']);
        Route::post('/clinical-notes', [CalendarController::class, 'storeClinicalNote'])->middleware('rbac:SVC,clinical_note,CREATE');

        Route::get('/messages/threads', [CalendarController::class, 'messageThreads']);
        Route::post('/messages/threads', [CalendarController::class, 'sendMessage']);
        Route::post('/messages/threads/{threadId}/reply', [CalendarController::class, 'replyToThread']);
        Route::patch('/messages/threads/{threadId}/flags', [CalendarController::class, 'toggleThreadFlags']);
        Route::get('/message-templates', [CalendarController::class, 'messageTemplates']);
        Route::post('/message-templates', [CalendarController::class, 'storeMessageTemplate']);
        Route::delete('/message-templates/{templateId}', [CalendarController::class, 'destroyMessageTemplate']);
        Route::get('/messaging-channels', [CalendarController::class, 'messagingChannels']);
        Route::put('/messaging-channels', [CalendarController::class, 'updateMessagingChannel']);
        Route::post('/reminders/run-due', [DashboardReportController::class, 'runDueReminders'])->middleware('rbac:CAL,reminder,CREATE');

        // Finance: Invoices, Quotations, Credit Notes, Expenses (5 tabs) & Tax Rates
        Route::get('/sales-invoices', [FinanceController::class, 'index'])->middleware('rbac:FIN,sale,READ');
        Route::post('/sales-invoices', [FinanceController::class, 'store'])->middleware(['rbac:FIN,sale,CREATE', 'idempotent']);
        Route::delete('/sales-invoices/{invoiceId}', [FinanceController::class, 'destroy'])->middleware('rbac:FIN,sale,DELETE');
        Route::post('/sales-invoices/{invoiceId}/payments', [FinanceController::class, 'recordPayment'])->middleware(['rbac:FIN,sale,CREATE', 'idempotent']);

        Route::get('/quotations', [FinanceController::class, 'quotations']);
        Route::post('/quotations', [FinanceController::class, 'storeQuotation']);
        Route::post('/quotations/{quotationId}/convert', [FinanceController::class, 'convertQuotation']);

        Route::get('/credit-notes', [FinanceController::class, 'creditNotes']);
        Route::post('/credit-notes', [FinanceController::class, 'issueCreditNote'])->middleware(['rbac:FIN,credit_note,APPROVE', 'idempotent']);

        Route::get('/expenses', [FinanceController::class, 'expenses'])->middleware('rbac:FIN,sale,READ');
        Route::post('/expenses', [FinanceController::class, 'storeExpense'])->middleware('rbac:FIN,expense,CREATE');
        Route::patch('/expenses/{expenseId}/status', [FinanceController::class, 'transitionExpense'])->middleware('rbac:FIN,expense,UPDATE');

        Route::get('/tax-rates', [FinanceController::class, 'taxRates']);
        Route::post('/tax-rates', [FinanceController::class, 'storeTaxRate']);
        Route::get('/tax-mappings', [FinanceController::class, 'taxMappings']);
        Route::post('/tax-mappings', [FinanceController::class, 'storeTaxMapping']);
        Route::delete('/tax-mappings/{mappingId}', [FinanceController::class, 'destroyTaxMapping']);

        Route::get('/commissions/rules', [FinanceController::class, 'commissionRules']);
        Route::post('/commissions/rules', [FinanceController::class, 'storeCommissionRule']);
        Route::delete('/commissions/rules/{ruleId}', [FinanceController::class, 'destroyCommissionRule']);
        Route::get('/commissions/ledger', [FinanceController::class, 'commissionLedger']);
        Route::post('/commissions/ledger/{ledgerId}/settle', [FinanceController::class, 'settleCommission']);

        Route::get('/refunds', [FinanceController::class, 'refunds'])->middleware('rbac:FIN,sale,READ');
        Route::post('/refunds', [FinanceController::class, 'storeRefund'])->middleware(['rbac:FIN,refund,CREATE', 'idempotent']);

        Route::get('/accounting/companies', [FinanceController::class, 'accountingCompanies']);
        Route::post('/accounting/companies', [FinanceController::class, 'storeAccountingCompany'])->middleware('rbac:FIN,accounting,CONFIGURE');
        Route::delete('/accounting/companies/{companyId}', [FinanceController::class, 'destroyAccountingCompany'])->middleware('rbac:FIN,accounting,CONFIGURE');
        Route::get('/accounting/exports', [FinanceController::class, 'accountingExports']);
        Route::post('/accounting/exports', [FinanceController::class, 'generateAccountingExport'])->middleware('rbac:INT,report,EXPORT');

        // Dashboard, Reports & Integrations
        Route::get('/dashboard/overview', [DashboardReportController::class, 'overview'])->middleware('rbac:INT,dashboard,READ');
        Route::get('/dashboard/announcements', [DashboardReportController::class, 'announcements']);
        Route::post('/dashboard/announcements', [DashboardReportController::class, 'storeAnnouncement']);
        Route::delete('/dashboard/announcements/{announcementId}', [DashboardReportController::class, 'destroyAnnouncement']);
        Route::get('/dashboard/quick-learning', [DashboardReportController::class, 'quickLearning']);
        Route::post('/dashboard/quick-learning', [DashboardReportController::class, 'storeQuickLearning']);
        Route::delete('/dashboard/quick-learning/{itemId}', [DashboardReportController::class, 'destroyQuickLearning']);
        Route::get('/reports/catalog', [DashboardReportController::class, 'reportCatalog'])->middleware('rbac:INT,report,READ');
        Route::get('/reports/run', [DashboardReportController::class, 'runReport'])->middleware('rbac:INT,report,READ');
        Route::get('/integrations/sweetpew', [DashboardReportController::class, 'sweetpewConnections']);
        Route::post('/integrations/sweetpew', [DashboardReportController::class, 'storeSweetpew']);
        Route::delete('/integrations/sweetpew/{connectionId}', [DashboardReportController::class, 'destroySweetpew']);
        Route::get('/bulk-imports', [DashboardReportController::class, 'bulkImports']);
        Route::post('/bulk-imports', [DashboardReportController::class, 'storeBulkImport'])->middleware('rbac:INT,import,CREATE');
        Route::get('/integrations/satusehat/config', [DashboardReportController::class, 'satusehatConfig'])->middleware('rbac:INT,satusehat,CONFIGURE');
        Route::put('/integrations/satusehat/config', [DashboardReportController::class, 'updateSatusehatConfig'])->middleware('rbac:INT,satusehat,CONFIGURE');
        Route::get('/integrations/media-storage/config', [DashboardReportController::class, 'mediaStorageConfig'])->middleware('rbac:LOC,branch,UPDATE');
        Route::put('/integrations/media-storage/config', [DashboardReportController::class, 'updateMediaStorageConfig'])->middleware('rbac:LOC,branch,UPDATE');
        Route::get('/integrations/ai-formatter/config', [DashboardReportController::class, 'aiFormatterConfig'])->middleware('rbac:LOC,branch,UPDATE');
        Route::put('/integrations/ai-formatter/config', [DashboardReportController::class, 'updateAiFormatterConfig'])->middleware('rbac:LOC,branch,UPDATE');
        Route::get('/integrations/ai-formatter/models', [DashboardReportController::class, 'aiFormatterModels'])->middleware('rbac:LOC,branch,UPDATE');
        Route::post('/integrations/ai-formatter/test', [DashboardReportController::class, 'testAiFormatter'])->middleware('rbac:LOC,branch,UPDATE');
        Route::get('/integrations/satusehat', [DashboardReportController::class, 'satusehatLogs']);
        Route::post('/integrations/satusehat/sync', [DashboardReportController::class, 'syncSatusehat'])->middleware('rbac:INT,satusehat,CONFIGURE');
        Route::get('/notifications', [DashboardReportController::class, 'notifications']);
        Route::post('/notifications/read-all', [DashboardReportController::class, 'markAllNotificationsRead']);
        Route::post('/notifications/{notificationId}/read', [DashboardReportController::class, 'markNotificationRead']);
        Route::post('/uploads', [DashboardReportController::class, 'uploadMedia']);
    });
});
