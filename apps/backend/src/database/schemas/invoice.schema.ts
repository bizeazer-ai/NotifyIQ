import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type InvoiceDocument = Invoice & Document;
export type InvoiceCounterDocument = InvoiceCounter & Document;

@Schema({ timestamps: true, collection: 'invoice_counters', versionKey: false })
export class InvoiceCounter {
  @Prop({ required: true, unique: true, index: true })
  year: number;

  @Prop({ required: true, default: 0 })
  seq: number;
}

export const InvoiceCounterSchema = SchemaFactory.createForClass(InvoiceCounter);

@Schema({ timestamps: true, versionKey: false })
export class Invoice {
  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'Workspace', index: true })
  workspaceId: MongooseSchema.Types.ObjectId | string;

  @Prop({ required: true, unique: true, index: true, trim: true })
  invoiceNumber: string; // Statutory Format: INV-YYYY-XXXXX (GST Rule 46)

  @Prop({ required: true, enum: ['free', 'growth', 'enterprise'], default: 'growth' })
  plan: string;

  @Prop({ required: true, type: Date })
  billingPeriodStart: Date;

  @Prop({ required: true, type: Date })
  billingPeriodEnd: Date;

  @Prop({ required: true, uppercase: true, trim: true, match: /^[A-Z]{3}$/, default: 'INR' })
  currency: string;

  @Prop({ required: true, min: 0 })
  baseAmount: number;

  @Prop({ default: 0, min: 0 })
  discountAmount: number;

  @Prop({ required: true, min: 0 })
  taxableAmount: number;

  @Prop({ default: '18%' })
  gstRate: string;

  @Prop({ default: 0, min: 0 })
  cgstAmount: number;

  @Prop({ default: 0, min: 0 })
  sgstAmount: number;

  @Prop({ default: 0, min: 0 })
  igstAmount: number;

  @Prop({ required: true, min: 0 })
  totalAmount: number;

  @Prop({ required: true, enum: ['stripe', 'razorpay', 'local'], default: 'razorpay' })
  paymentGateway: string;

  @Prop({ required: true, index: true, trim: true })
  paymentId: string; // Stripe PaymentIntent ID / charge ID or Razorpay payment ID

  @Prop({ type: String, default: null, trim: true })
  orderId: string | null;

  @Prop({ required: true, enum: ['paid', 'refunded', 'void'], default: 'paid' })
  status: string;

  @Prop({
    type: {
      legalName: { type: String, default: 'Aadi IT Services LLP' },
      tradeName: { type: String, default: 'NotifyIQ' },
      gstin: { type: String, default: '07AAAAA0000A1Z5' },
      pan: { type: String, default: 'AAAAA0000A' },
      hsnCode: { type: String, default: '998314' },
      addressLine1: { type: String, default: 'Tower B, Cyber City, Sector 24' },
      city: { type: String, default: 'Gurugram' },
      state: { type: String, default: 'Haryana' },
      postalCode: { type: String, default: '122002' },
      country: { type: String, default: 'India' },
      supportEmail: { type: String, default: 'billing@aadiitservices.com' },
    },
    default: {
      legalName: 'Aadi IT Services LLP',
      tradeName: 'NotifyIQ',
      gstin: '07AAAAA0000A1Z5',
      pan: 'AAAAA0000A',
      hsnCode: '998314',
      addressLine1: 'Tower B, Cyber City, Sector 24',
      city: 'Gurugram',
      state: 'Haryana',
      postalCode: '122002',
      country: 'India',
      supportEmail: 'billing@aadiitservices.com',
    },
  })
  sellerDetails: {
    legalName: string;
    tradeName: string;
    gstin: string;
    pan: string;
    hsnCode: string;
    addressLine1: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    supportEmail: string;
  };

  @Prop({
    type: {
      companyName: { type: String, default: '' },
      taxId: { type: String, default: 'URP (Unregistered Person)' },
      billingEmail: { type: String, default: '' },
      phone: { type: String, default: '' },
      addressLine1: { type: String, default: '' },
      city: { type: String, default: '' },
      state: { type: String, default: '' },
      postalCode: { type: String, default: '' },
      country: { type: String, default: 'India' },
    },
    default: {
      companyName: '',
      taxId: 'URP (Unregistered Person)',
      billingEmail: '',
      phone: '',
      addressLine1: '',
      city: '',
      state: '',
      postalCode: '',
      country: 'India',
    },
  })
  buyerDetails: {
    companyName: string;
    taxId: string;
    billingEmail: string;
    phone: string;
    addressLine1: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };

  @Prop({ type: String, default: null, trim: true })
  couponCode: string | null;

  @Prop({ type: String, default: null })
  pdfUrl: string | null;

  @Prop({ type: String, default: '' })
  notes: string;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  details: Record<string, any>;
}

export const InvoiceSchema = SchemaFactory.createForClass(Invoice);

InvoiceSchema.index({ workspaceId: 1, createdAt: -1 });
InvoiceSchema.index({ paymentId: 1 }, { unique: true, sparse: true });
InvoiceSchema.index({ invoiceNumber: 1 }, { unique: true });
