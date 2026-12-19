export type AppRole = 'customer' | 'dealer' | 'admin';
export type CurrencyCode = 'INR';
export type ISODateTimeString = string;

export const PRODUCT_CATEGORIES = {
  roWaterPurifier: 'ro-water-purifier',
  uvWaterPurifier: 'uv-water-purifier',
  ufWaterPurifier: 'uf-water-purifier',
  roUvWaterPurifier: 'ro-uv-water-purifier',
  waterDispenser: 'water-dispenser',
  filtersAccessories: 'filters-accessories',
} as const;

export const PRODUCT_CATEGORY_OPTIONS = [
  { label: 'RO Water Purifiers', value: PRODUCT_CATEGORIES.roWaterPurifier },
  { label: 'UV Water Purifiers', value: PRODUCT_CATEGORIES.uvWaterPurifier },
  { label: 'UF Water Purifiers', value: PRODUCT_CATEGORIES.ufWaterPurifier },
  { label: 'RO+UV Water Purifiers', value: PRODUCT_CATEGORIES.roUvWaterPurifier },
  { label: 'Water Dispensers', value: PRODUCT_CATEGORIES.waterDispenser },
  { label: 'Filters and Accessories', value: PRODUCT_CATEGORIES.filtersAccessories },
] as const;

export type ProductCategory =
  (typeof PRODUCT_CATEGORIES)[keyof typeof PRODUCT_CATEGORIES];

export function isProductCategory(value: unknown): value is ProductCategory {
  return Object.values(PRODUCT_CATEGORIES).some((category) => category === value);
}

export interface Money {
  amountInPaise: number;
  currency: CurrencyCode;
}

export interface UserProfile {
  uid: string;
  role: AppRole;
  displayName: string;
  email?: string;
  phoneNumber?: string;
  requestedRole?: Exclude<AppRole, 'admin'>;
  dealerStatus?: 'not-requested' | 'pending' | 'approved' | 'rejected';
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export interface ProductImage {
  secureUrl: string;
  cloudinaryPublicId?: string;
  altText: string;
}

export interface Product {
  id: string;
  sku: string;
  slug: string;
  brand: string;
  name: string;
  description: string;
  category: ProductCategory;
  images: ProductImage[];
  retailPrice: Money;
  rating: number;
  reviewCount: number;
  stockQuantity: number;
  specifications: Record<string, string>;
  isActive: boolean;
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export interface DealerWholesalePrice {
  productId: string;
  dealerId?: string;
  unitPrice: Money;
  minimumOrderQuantity: number;
  updatedAt: ISODateTimeString;
}

export interface DealerPriceTier {
  minimumQuantity: number;
  unitPrice: Money;
}

export interface DealerPrice {
  dealerId: string;
  productId: string;
  minimumOrderQuantity: number;
  unitPrice: Money;
  quantityTiers?: DealerPriceTier[];
}

export interface CartLine {
  productId: string;
  quantity: number;
}

export interface Cart {
  userId: string;
  lines: CartLine[];
  updatedAt: ISODateTimeString;
}

export interface GeoCoordinates {
  latitude: number;
  longitude: number;
}

export interface Address {
  id: string;
  recipientName: string;
  phoneNumber: string;
  addressLine1: string;
  addressLine2?: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  coordinates?: GeoCoordinates;
  label?: string;
  isDefault?: boolean;
}

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type PaymentStatus = 'pending' | 'authorized' | 'paid' | 'failed' | 'refunded';

export interface OrderLine {
  productId: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: Money;
  lineTotal: Money;
}

export interface PaymentDetails {
  provider: 'razorpay';
  status: PaymentStatus;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpayPaymentLinkId?: string;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  buyerId: string;
  amount: Money;
  provider: 'razorpay';
  status: PaymentStatus;
  razorpayPaymentLinkId?: string;
  razorpayPaymentId?: string;
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export interface Order {
  id: string;
  orderNumber: string;
  buyerId: string;
  buyerRole: 'customer' | 'dealer';
  lines: OrderLine[];
  subtotal: Money;
  total: Money;
  status: OrderStatus;
  payment: PaymentDetails;
  shippingAddress: Address;
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export type ServiceType = 'installation' | 'maintenance' | 'repair';
export type BookingStatus = 'requested' | 'confirmed' | 'in-progress' | 'completed' | 'cancelled';

export interface ServiceBooking {
  id: string;
  customerId: string;
  serviceType: ServiceType;
  address: Address;
  requestedAt: ISODateTimeString;
  status: BookingStatus;
  notes?: string;
  contactName?: string;
  contactPhone?: string;
  scheduledDate?: string;
  timeSlot?: string;
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: 'order' | 'payment' | 'service';
  referenceId?: string;
  readAt?: ISODateTimeString;
  createdAt: ISODateTimeString;
}

export interface PushDeviceToken {
  token: string;
  platform: 'android';
  updatedAt: ISODateTimeString;
}
