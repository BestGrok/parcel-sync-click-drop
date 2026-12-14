// Types for the Royal Mail Click & Drop public API v1.
// Source of truth: https://api.parcel.royalmail.com/doc/v1/click-and-drop-api-v1.yaml
// (snapshot in docs/research/click-and-drop-api-v1.yaml, release 20261211.4).
// Only the fields this app uses are typed; the API accepts more.

export type PackageFormat =
  | "undefined"
  | "letter"
  | "largeLetter"
  | "smallParcel"
  | "mediumParcel"
  | "largeParcel"
  | "parcel"
  | "documents";

export type CustomsCategory =
  | "none"
  | "gift"
  | "commercialSample"
  | "documents"
  | "other"
  | "returnedGoods"
  | "commercialSaleOfGoods"
  | "eCommerceSaleOfGoods";

export interface AddressRequest {
  fullName?: string; // max 210
  companyName?: string; // max 100
  addressLine1: string; // max 100
  addressLine2?: string;
  addressLine3?: string;
  city: string; // max 100
  county?: string;
  postcode?: string; // max 20
  countryCode: string; // max 3
}

export interface RecipientDetailsRequest {
  address: AddressRequest;
  phoneNumber?: string; // max 25
  emailAddress?: string; // max 254
}

export interface ProductItemRequest {
  name?: string; // max 800
  SKU?: string; // max 100. NB: SKU + unitValue + unitWeightInGrams OVERWRITES the merchant's saved C&D product.
  quantity: number;
  unitValue?: number;
  unitWeightInGrams?: number;
  customsDescription?: string; // max 255
  customsCode?: string; // max 10
  originCountryCode?: string; // max 3
  customsDeclarationCategory?: CustomsCategory;
}

export interface ShipmentPackageRequest {
  weightInGrams: number;
  packageFormatIdentifier: PackageFormat | string;
  contents?: ProductItemRequest[];
}

export interface PostageDetailsRequest {
  sendNotificationsTo?: "sender" | "recipient" | "billing";
  serviceCode?: string; // max 10
  shippingAccountName?: string;
  receiveEmailNotification?: boolean;
  receiveSmsNotification?: boolean;
  requestSignatureUponDelivery?: boolean;
  safePlace?: string;
  IOSSNumber?: string;
  recipientEoriNumber?: string;
}

export interface TagRequest {
  key: string;
  value: string;
}

export interface CreateOrderRequest {
  orderReference?: string; // max 40, our idempotency key
  isRecipientABusiness?: boolean;
  recipient: RecipientDetailsRequest;
  sender?: { tradingName?: string; phoneNumber?: string; emailAddress?: string };
  billing?: { address?: AddressRequest; phoneNumber?: string; emailAddress?: string };
  packages?: ShipmentPackageRequest[];
  orderDate: string; // ISO date-time
  plannedDespatchDate?: string;
  specialInstructions?: string; // max 500
  subtotal: number;
  shippingCostCharged: number;
  otherCosts?: number;
  total: number;
  currencyCode?: string;
  orderTax?: number;
  customsDeclarationCategory?: Exclude<CustomsCategory, "none">;
  postageDetails?: PostageDetailsRequest;
  tags?: TagRequest[];
  label?: { includeLabelInResponse: boolean; includeCN?: boolean; includeReturnsLabel?: boolean }; // OBA only
}

export interface CreatePackagesResponse {
  packageNumber?: number;
  trackingNumber?: string;
}

export interface OrderInfo {
  orderIdentifier: number;
  orderReference?: string;
  createdOn: string;
  orderDate?: string;
  printedOn?: string;
  manifestedOn?: string;
  shippedOn?: string;
  trackingNumber?: string;
  packages?: CreatePackagesResponse[];
}

export interface CreatedOrder extends OrderInfo {
  label?: string; // base64 PDF, OBA only
  labelErrors?: { message?: string; code?: string }[];
  generatedDocuments?: string[];
}

export interface CreateOrderError {
  errorCode?: number;
  errorMessage?: string;
  fields?: { fieldName?: string; value?: string }[];
}

export interface FailedOrder {
  order?: CreateOrderRequest;
  errors?: CreateOrderError[];
}

export interface CreateOrdersResponse {
  successCount?: number;
  errorsCount?: number;
  createdOrders?: CreatedOrder[];
  failedOrders?: FailedOrder[];
}

export interface GetOrdersResponse {
  orders?: OrderInfo[];
  continuationToken?: string;
}

export interface UpdateOrderStatusRequest {
  orderIdentifier?: number;
  orderReference?: string;
  status: "new" | "despatched" | "despatchedByOtherCourier";
  trackingNumber?: string;
  despatchDate?: string;
  shippingCarrier?: string;
  shippingService?: string;
}

export interface UpdateOrderStatusResponse {
  updatedOrders?: { orderIdentifier?: number; orderReference?: string; status?: string }[];
  errors?: { orderIdentifier?: number; orderReference?: string; status?: string; code?: string; message?: string }[];
}

export interface DeleteOrdersResponse {
  deletedOrders?: { orderIdentifier?: number; orderReference?: string; orderInfo?: string }[];
  errors?: { orderIdentifier?: number; orderReference?: string; code?: string; message?: string }[];
}

export interface VersionInfo {
  commit?: string;
  build?: string;
  release?: string;
  releaseDate?: string;
}
