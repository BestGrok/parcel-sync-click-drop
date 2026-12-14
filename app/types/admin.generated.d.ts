/* eslint-disable eslint-comments/disable-enable-pair */
/* eslint-disable eslint-comments/no-unlimited-disable */
/* eslint-disable */
import type * as AdminTypes from './admin.types.js';

export type OpenFulfillmentOrdersQueryVariables = AdminTypes.Exact<{
  id: AdminTypes.Scalars['ID']['input'];
}>;


export type OpenFulfillmentOrdersQuery = { order?: AdminTypes.Maybe<(
    Pick<AdminTypes.Order, 'id' | 'displayFulfillmentStatus'>
    & { fulfillmentOrders: { nodes: Array<(
        Pick<AdminTypes.FulfillmentOrder, 'id' | 'status'>
        & { assignedLocation: { location?: AdminTypes.Maybe<Pick<AdminTypes.Location, 'id'>> } }
      )> } }
  )> };

export type FulfilWithTrackingMutationVariables = AdminTypes.Exact<{
  fulfillment: AdminTypes.FulfillmentInput;
}>;


export type FulfilWithTrackingMutation = { fulfillmentCreate?: AdminTypes.Maybe<{ fulfillment?: AdminTypes.Maybe<(
      Pick<AdminTypes.Fulfillment, 'id' | 'status'>
      & { trackingInfo: Array<Pick<AdminTypes.FulfillmentTrackingInfo, 'company' | 'number' | 'url'>> }
    )>, userErrors: Array<Pick<AdminTypes.UserError, 'field' | 'message'>> }> };

export type OrderForSyncQueryVariables = AdminTypes.Exact<{
  id: AdminTypes.Scalars['ID']['input'];
}>;


export type OrderForSyncQuery = { order?: AdminTypes.Maybe<(
    Pick<AdminTypes.Order, 'id' | 'name' | 'createdAt' | 'cancelledAt' | 'displayFinancialStatus' | 'displayFulfillmentStatus' | 'currencyCode' | 'taxesIncluded' | 'email' | 'phone' | 'note' | 'tags'>
    & { currentSubtotalPriceSet: { shopMoney: Pick<AdminTypes.MoneyV2, 'amount'> }, currentShippingPriceSet: { shopMoney: Pick<AdminTypes.MoneyV2, 'amount'> }, currentTotalTaxSet: { shopMoney: Pick<AdminTypes.MoneyV2, 'amount'> }, currentTotalPriceSet: { shopMoney: Pick<AdminTypes.MoneyV2, 'amount'> }, shippingAddress?: AdminTypes.Maybe<Pick<AdminTypes.MailingAddress, 'name' | 'company' | 'address1' | 'address2' | 'city' | 'province' | 'zip' | 'countryCodeV2' | 'phone'>>, shippingLine?: AdminTypes.Maybe<Pick<AdminTypes.ShippingLine, 'title'>>, fulfillmentOrders: { nodes: Array<{ assignedLocation: { location?: AdminTypes.Maybe<Pick<AdminTypes.Location, 'id'>> }, lineItems: { nodes: Array<(
            Pick<AdminTypes.FulfillmentOrderLineItem, 'remainingQuantity'>
            & { weight?: AdminTypes.Maybe<Pick<AdminTypes.Weight, 'unit' | 'value'>>, lineItem: (
              Pick<AdminTypes.LineItem, 'id' | 'sku' | 'name' | 'requiresShipping'>
              & { discountedUnitPriceAfterAllDiscountsSet: { shopMoney: Pick<AdminTypes.MoneyV2, 'amount'> }, product?: AdminTypes.Maybe<Pick<AdminTypes.Product, 'id'>>, variant?: AdminTypes.Maybe<{ inventoryItem: Pick<AdminTypes.InventoryItem, 'harmonizedSystemCode' | 'countryCodeOfOrigin'> }> }
            ) }
          )> } }> } }
  )> };

export type OpenOrdersQueryVariables = AdminTypes.Exact<{
  query: AdminTypes.Scalars['String']['input'];
  after?: AdminTypes.InputMaybe<AdminTypes.Scalars['String']['input']>;
}>;


export type OpenOrdersQuery = { orders: { nodes: Array<Pick<AdminTypes.Order, 'id' | 'name' | 'updatedAt' | 'cancelledAt' | 'displayFinancialStatus' | 'displayFulfillmentStatus'>>, pageInfo: Pick<AdminTypes.PageInfo, 'hasNextPage' | 'endCursor'> } };

export type ActivePlanQueryVariables = AdminTypes.Exact<{ [key: string]: never; }>;


export type ActivePlanQuery = { currentAppInstallation: { activeSubscriptions: Array<Pick<AdminTypes.AppSubscription, 'name' | 'status'>> } };

export type LocationsQueryVariables = AdminTypes.Exact<{ [key: string]: never; }>;


export type LocationsQuery = { locations: { nodes: Array<Pick<AdminTypes.Location, 'id' | 'name' | 'isActive'>> } };

export type PopulateProductMutationVariables = AdminTypes.Exact<{
  product: AdminTypes.ProductCreateInput;
}>;


export type PopulateProductMutation = { productCreate?: AdminTypes.Maybe<{ product?: AdminTypes.Maybe<(
      Pick<AdminTypes.Product, 'id' | 'title' | 'handle' | 'status'>
      & { variants: { edges: Array<{ node: Pick<AdminTypes.ProductVariant, 'id' | 'price' | 'barcode' | 'createdAt'> }> } }
    )> }> };

export type ShopifyReactRouterTemplateUpdateVariantMutationVariables = AdminTypes.Exact<{
  productId: AdminTypes.Scalars['ID']['input'];
  variants: Array<AdminTypes.ProductVariantsBulkInput> | AdminTypes.ProductVariantsBulkInput;
}>;


export type ShopifyReactRouterTemplateUpdateVariantMutation = { productVariantsBulkUpdate?: AdminTypes.Maybe<{ productVariants?: AdminTypes.Maybe<Array<Pick<AdminTypes.ProductVariant, 'id' | 'price' | 'barcode' | 'createdAt'>>> }> };

interface GeneratedQueryTypes {
  "#graphql\n  query OpenFulfillmentOrders($id: ID!) {\n    order(id: $id) {\n      id\n      displayFulfillmentStatus\n      fulfillmentOrders(first: 20, query: \"status:OPEN OR status:IN_PROGRESS\") {\n        nodes { id status assignedLocation { location { id } } }\n      }\n    }\n  }": {return: OpenFulfillmentOrdersQuery, variables: OpenFulfillmentOrdersQueryVariables},
  "#graphql\n  query OrderForSync($id: ID!) {\n    order(id: $id) {\n      id\n      name\n      createdAt\n      cancelledAt\n      displayFinancialStatus\n      displayFulfillmentStatus\n      currencyCode\n      taxesIncluded\n      email\n      phone\n      note\n      tags\n      currentSubtotalPriceSet { shopMoney { amount } }\n      currentShippingPriceSet { shopMoney { amount } }\n      currentTotalTaxSet { shopMoney { amount } }\n      currentTotalPriceSet { shopMoney { amount } }\n      shippingAddress { name company address1 address2 city province zip countryCodeV2 phone }\n      shippingLine { title }\n      fulfillmentOrders(first: 10, query: \"status:OPEN OR status:IN_PROGRESS\") {\n        nodes {\n          assignedLocation { location { id } }\n          lineItems(first: 100) {\n            nodes {\n              remainingQuantity\n              weight { unit value }\n              lineItem {\n                id\n                sku\n                name\n                requiresShipping\n                discountedUnitPriceAfterAllDiscountsSet { shopMoney { amount } }\n                product { id }\n                variant { inventoryItem { harmonizedSystemCode countryCodeOfOrigin } }\n              }\n            }\n          }\n        }\n      }\n    }\n  }": {return: OrderForSyncQuery, variables: OrderForSyncQueryVariables},
  "#graphql\n  query OpenOrders($query: String!, $after: String) {\n    orders(first: 100, after: $after, sortKey: UPDATED_AT, query: $query) {\n      nodes { id name updatedAt cancelledAt displayFinancialStatus displayFulfillmentStatus }\n      pageInfo { hasNextPage endCursor }\n    }\n  }": {return: OpenOrdersQuery, variables: OpenOrdersQueryVariables},
  "#graphql\n  query ActivePlan {\n    currentAppInstallation { activeSubscriptions { name status } }\n  }": {return: ActivePlanQuery, variables: ActivePlanQueryVariables},
  "#graphql\n  query Locations {\n    locations(first: 50) { nodes { id name isActive } }\n  }": {return: LocationsQuery, variables: LocationsQueryVariables},
}

interface GeneratedMutationTypes {
  "#graphql\n  mutation FulfilWithTracking($fulfillment: FulfillmentInput!) {\n    fulfillmentCreate(fulfillment: $fulfillment) {\n      fulfillment { id status trackingInfo { company number url } }\n      userErrors { field message }\n    }\n  }": {return: FulfilWithTrackingMutation, variables: FulfilWithTrackingMutationVariables},
  "#graphql\n      mutation populateProduct($product: ProductCreateInput!) {\n        productCreate(product: $product) {\n          product {\n            id\n            title\n            handle\n            status\n            variants(first: 10) {\n              edges {\n                node {\n                  id\n                  price\n                  barcode\n                  createdAt\n                }\n              }\n            }\n          }\n        }\n      }": {return: PopulateProductMutation, variables: PopulateProductMutationVariables},
  "#graphql\n    mutation shopifyReactRouterTemplateUpdateVariant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {\n      productVariantsBulkUpdate(productId: $productId, variants: $variants) {\n        productVariants {\n          id\n          price\n          barcode\n          createdAt\n        }\n      }\n    }": {return: ShopifyReactRouterTemplateUpdateVariantMutation, variables: ShopifyReactRouterTemplateUpdateVariantMutationVariables},
}
declare module '@shopify/admin-api-client' {
  type InputMaybe<T> = AdminTypes.InputMaybe<T>;
  interface AdminQueries extends GeneratedQueryTypes {}
  interface AdminMutations extends GeneratedMutationTypes {}
}
