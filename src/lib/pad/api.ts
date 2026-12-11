import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware, optionalAuthMiddleware } from "@/lib/auth/middleware";
import { parsePurchase, ROLES, SIM_OUTCOMES, vehicleDetailsSchema } from "@/lib/pad/domain";

async function store() {
  return import("./store.server");
}

export const getCatalog = createServerFn({ method: "GET" }).handler(async () => (await store()).getCatalog());

export const getPublicConfig = createServerFn({ method: "GET" }).handler(async () => (await store()).getPublicConfig());

export const previewQuote = createServerFn({ method: "POST" })
  .validator((raw: unknown) =>
    z
      .object({
        tariffItemId: z.string().min(1),
        band: z.enum(["0_12", "12_24", "24_48"]).optional(),
        extraPeriods: z.number().int().min(0).max(30).optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data }) => (await store()).previewQuote(data));

export const purchase = createServerFn({ method: "POST" })
  .middleware([optionalAuthMiddleware])
  .validator((raw: unknown) => parsePurchase(raw))
  .handler(async ({ data, context }) => (await store()).runPurchase({ ...data, channel: "online" }, context.userId ?? null));

export const purchaseCounter = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => parsePurchase(raw))
  .handler(async ({ data, context }) => (await store()).runPurchase({ ...data, channel: "counter" }, context.userId));

export const getTicket = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ reference: z.string().min(4).max(40), phone: z.string().min(8).max(24) }).parse(raw))
  .handler(async ({ data }) => (await store()).getTicket(data.reference, data.phone));

export const findTickets = createServerFn({ method: "POST" })
  .validator((raw: unknown) =>
    z.object({ phone: z.string().trim().min(8).max(20), secret: z.string().trim().max(24).optional() }).parse(raw),
  )
  .handler(async ({ data }) => (await store()).ticketsByPhone(data.phone, data.secret ?? ""));

export const recoverPayment = createServerFn({ method: "POST" })
  .validator((raw: unknown) =>
    z.object({ orderReference: z.string().min(4), phone: z.string().min(8), providerRef: z.string().optional() }).parse(raw),
  )
  .handler(async ({ data }) => (await store()).recover(data));

export const ticketPdf = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ reference: z.string().max(40), phone: z.string().max(24) }).parse(raw))
  .handler(async ({ data }) => (await store()).ticketPdf(data.reference, data.phone));

export const holderPhoto = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ reference: z.string().max(40), phone: z.string().max(24) }).parse(raw))
  .handler(async ({ data }) => (await store()).photoForTicket(data.reference, data.phone));

export const myAccess = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).staffByUser(context.userId));

export const claimSuper = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ fullName: z.string().min(2).max(80), code: z.string().max(80).optional() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).claimSuper(context.userId, data.fullName, data.code ?? ""));

export const enrollMfa = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).enroll(context.userId));

export const confirmMfa = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ code: z.string().min(6).max(8) }).parse(raw))
  .handler(async ({ data, context }) => (await store()).confirmMfa(context.userId, data.code));

export const stepUp = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ code: z.string().min(6).max(8) }).parse(raw))
  .handler(async ({ data, context }) => (await store()).stepUp(context.userId, data.code));

export const assignStaff = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) =>
    z.object({
      email: z.string().email(),
      role: z.enum(ROLES),
      fullName: z.string().trim().min(2).max(80),
      checkpointId: z.string().optional(),
      password: z.string().min(8).max(80).optional(),
    }).parse(raw),
  )
  .handler(async ({ data, context }) => (await store()).assignStaff(context.userId, data));

export const staffSetupNeeded = createServerFn({ method: "GET" })
  .handler(async () => (await store()).staffSetupNeeded());

export const listStaff = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listStaff(context.userId));

export const revokeSessions = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ userId: z.string() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).revokeUserSessions(context.userId, data.userId));

export const dashboard = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).dashboard(context.userId));

export const listTickets = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ q: z.string().max(80).optional() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).listTickets(context.userId, data.q ?? ""));

export const listPayments = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listPayments(context.userId));

export const listParking = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listParking(context.userId));

export const paymentCenter = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).paymentCenter(context.userId));

export const saveSimulation = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) =>
    z.object({
      outcome: z.enum(SIM_OUTCOMES),
      responseMs: z.number().int().min(0).max(3000),
      delayMs: z.number().int().min(1000).max(120000),
      providerAvailable: z.boolean(),
    }).parse(raw),
  )
  .handler(async ({ data, context }) => (await store()).saveSimulation(context.userId, data));

const PROVIDER_ENV = z.enum(["api_test", "live"]);

export const paymentStatus = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ orderReference: z.string().min(4).max(40), phone: z.string().min(6).max(30) }).parse(raw))
  .handler(async ({ data }) => (await store()).paymentStatus(data.orderReference, data.phone));

export const paymentSettings = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).paymentSettings(context.userId));

export const saveSmobilpayKeys = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) =>
    z.object({
      environment: PROVIDER_ENV,
      token: z.string().min(8).max(300),
      secret: z.string().min(8).max(300),
      code: z.string().regex(/^\d{6}$/),
    }).parse(raw),
  )
  .handler(async ({ data, context }) => (await store()).saveSmobilpayKeys(context.userId, data));

export const clearSmobilpayKeys = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ environment: PROVIDER_ENV, code: z.string().regex(/^\d{6}$/) }).parse(raw))
  .handler(async ({ data, context }) => (await store()).clearSmobilpayKeys(context.userId, data));

export const testSmobilpay = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ environment: PROVIDER_ENV }).parse(raw))
  .handler(async ({ data, context }) => (await store()).testSmobilpay(context.userId, data.environment));

export const setPaymentMode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) =>
    z.object({
      mode: z.enum(["simulation", "api_test", "live"]),
      code: z.string().regex(/^\d{6}$/),
      confirm: z.string().max(20).optional(),
    }).parse(raw),
  )
  .handler(async ({ data, context }) => (await store()).setPaymentMode(context.userId, data));

export const reconcilePayments = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).reconcilePayments(context.userId));

export const suspendPurchases = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ open: z.boolean() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).suspendPurchases(context.userId, data.open));

export const setCheckpointMode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ mode: z.enum(["demonstration", "production"]) }).parse(raw))
  .handler(async ({ data, context }) => (await store()).setCheckpointMode(context.userId, data.mode));

export const listCheckpoints = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listCheckpoints(context.userId));

export const saveCheckpoint = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) =>
    z.object({
      id: z.string().max(60).nullish(),
      code: z.string().max(20),
      nameEn: z.string().max(60),
      nameFr: z.string().max(60).optional(),
      kind: z.string().max(30),
      status: z.string().max(30),
      allowed: z.array(z.string().max(30)).max(20),
    }).parse(raw),
  )
  .handler(async ({ data, context }) => (await store()).saveCheckpoint(context.userId, data));

export const setCheckpointStatus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ id: z.string().max(60), status: z.enum(["operational", "inactive"]) }).parse(raw))
  .handler(async ({ data, context }) => (await store()).setCheckpointStatus(context.userId, data.id, data.status));

export const verifyTicket = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ query: z.string().min(4).max(200), networkOk: z.boolean() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).verifyTicket(context.userId, data.query, data.networkOk));

export const authorizeAccess = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) =>
    z.object({
      ticketId: z.string(),
      idNumber: z.string().max(40).optional(),
      plate: z.string().max(16).optional(),
      inspected: z.boolean().optional(),
      deny: z.boolean().optional(),
      kind: z.enum(["entry", "exit"]),
    }).parse(raw),
  )
  .handler(async ({ data, context }) => (await store()).authorize(context.userId, data));

export const staffPhoto = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ photoId: z.string() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).staffPhoto(context.userId, data.photoId));

export const reportIncident = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ summary: z.string().min(3).max(500), ticketRef: z.string().optional() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).reportIncident(context.userId, data.summary, data.ticketRef));

export const entryLog = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => {
    const kind = raw && typeof raw === "object" && raw !== null && "kind" in raw ? (raw as { kind?: unknown }).kind : undefined;
    return { kind: kind === "entry" || kind === "exit" ? kind : null };
  })
  .handler(async ({ data, context }) => (await store()).entryLog(context.userId, data.kind));

export const supervision = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).supervision(context.userId));

export const listSupport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listSupport(context.userId));

export const updateSupport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ id: z.string(), status: z.string(), notes: z.string() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).updateSupport(context.userId, data.id, data.status, data.notes));

export const requestRefund = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ orderReference: z.string(), reason: z.string().min(3) }).parse(raw))
  .handler(async ({ data, context }) => (await store()).requestRefund(context.userId, data.orderReference, data.reason));

export const decideRefund = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ id: z.string(), approve: z.boolean() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).decideRefund(context.userId, data.id, data.approve));

export const listRefunds = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listRefunds(context.userId));

export const listAudit = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listAudit(context.userId));

export const systemHealth = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).health(context.userId));

export const proposeTariff = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) =>
    z.object({
      itemId: z.string(),
      amountFlat: z.number().int().min(0).optional(),
      priceDay: z.number().int().min(0).max(5_000_000).optional(),
      priceWeek: z.number().int().min(0).max(5_000_000).optional(),
      priceMonth: z.number().int().min(0).max(5_000_000).optional(),
      status: z.string().optional(),
    }).parse(raw),
  )
  .handler(async ({ data, context }) =>
    (await store()).proposeTariff(context.userId, data.itemId, {
      amountFlat: data.amountFlat, priceDay: data.priceDay, priceWeek: data.priceWeek, priceMonth: data.priceMonth, status: data.status,
    }),
  );

export const decideTariff = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ requestId: z.string(), approve: z.boolean() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).decideTariff(context.userId, data.requestId, data.approve));

export const listApprovals = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listApprovals(context.userId));

export const createCompany = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ name: z.string().min(2).max(120) }).parse(raw))
  .handler(async ({ data, context }) => (await store()).createCompany(context.userId, data.name));

export const listCompanies = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listCompanies(context.userId));

export const addVehicle = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) =>
    z.object({ companyId: z.string(), plate: z.string().trim().min(2).max(16), category: z.string().max(40) }).merge(vehicleDetailsSchema.omit({ cargo: true })).parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { companyId, plate, category, ...details } = data;
    return (await store()).addVehicle(context.userId, companyId, plate, category, details);
  });

export const listVehicles = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ companyId: z.string() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).listVehicles(context.userId, data.companyId));

export const recentPayments = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ environment: z.string() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).recentPayments(context.userId, data.environment));

export const seedSynthetic = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).seedSynthetic(context.userId));

export const listIncidents = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).listIncidents(context.userId));

/** Public card authenticity check (signed QR only; minimal data, rate limited). */
export const verifyCard = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ payload: z.string().trim().min(4).max(120) }).parse(raw))
  .handler(async ({ data }) => (await store()).verifyPublic(data.payload));


export const staffSearchByPhone = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ phone: z.string().trim().min(8).max(24) }).parse(raw))
  .handler(async ({ data, context }) => (await store()).staffSearchByPhone(context.userId, data.phone));

export const myAccount = createServerFn({ method: "GET" })
  .middleware([optionalAuthMiddleware])
  .handler(async ({ context }) => (await store()).getPublicAccount(context.userId));

export const registerPublicAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({
    kind: z.enum(["individual", "company"]),
    phone: z.string().trim().max(24).optional(),
    companyName: z.string().trim().max(80).optional(),
  }).parse(raw))
  .handler(async ({ data, context }) => (await store()).registerPublicAccount(context.userId, data));

export const resolveLoginEmail = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ identifier: z.string().trim().min(3).max(80) }).parse(raw))
  .handler(async ({ data }) => {
    // Always take a similar path; never return whether a phone exists.
    const email = await (await store()).resolveLoginEmail(data.identifier);
    return { email: email ?? (data.identifier.includes("@") ? data.identifier.trim().toLowerCase() : "") };
  });

export const myTickets = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).myTickets(context.userId));

export const claimTicket = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ reference: z.string().trim().min(4).max(40), phone: z.string().trim().min(8).max(24) }).parse(raw))
  .handler(async ({ data, context }) => (await store()).claimTicket(context.userId, data.reference, data.phone));

export const approveCompany = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => z.object({ companyId: z.string(), approve: z.boolean() }).parse(raw))
  .handler(async ({ data, context }) => (await store()).approveCompany(context.userId, data.companyId, data.approve));

const holderSchema = z.object({
  holderName: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(8).max(24),
  idType: z.string().trim().max(40).optional(),
  idNumber: z.string().trim().max(40).optional(),
  vehiclePlate: z.string().trim().max(16).optional(),
}).merge(vehicleDetailsSchema);

export const purchaseBulk = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) => {
    const base = parsePurchase({ ...(raw as object), holderName: (raw as { holders?: { holderName?: string }[] }).holders?.[0]?.holderName ?? (raw as { holderName?: string }).holderName, phone: (raw as { holders?: { phone?: string }[] }).holders?.[0]?.phone ?? (raw as { phone?: string }).phone });
    const holders = z.array(holderSchema).min(1).max(50).parse((raw as { holders?: unknown }).holders);
    return { ...base, holders };
  })
  .handler(async ({ data, context }) => (await store()).runBulkPurchase(data, context.userId));

export const companyOrders = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => (await store()).companyOrders(context.userId));

export const getCardSignature = createServerFn({ method: "GET" })
  .handler(async () => (await store()).getCardSignature());

export const saveCardSignature = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((raw: unknown) =>
    z.object({
      name: z.string().max(60).optional(),
      titleEn: z.string().max(80).optional(),
      titleFr: z.string().max(80).optional(),
      imageBase64: z.string().max(600_000).optional(),
      imageMime: z.enum(["image/png", "image/jpeg", "image/webp"]).optional(),
      removeImage: z.boolean().optional(),
    }).parse(raw),
  )
  .handler(async ({ data, context }) => (await store()).saveCardSignature(context.userId, data));
