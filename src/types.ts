export interface User {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  whatsapp: string;
  business_name: string;
  role: 'user' | 'agent' | 'super_admin';
  status: 'active' | 'suspended';
  store_access: boolean;
  api_access: boolean;
  wallet_balance: number;
  referral_code: string;
  api_key?: string;
  created_at: string;
}

export interface DataPackage {
  id: number;
  network: 'AT - iShare' | 'TELECEL' | 'MTN' | 'AT - BigTime' | string;
  volume_gb: number;
  label: string;
  price: number;
  base_price?: number;
  non_agent_price?: number;
  active?: number | boolean;
}

export interface Order {
  id: number;
  order_code: string;
  user_id?: number;
  buyer_email?: string;
  store_id?: number;
  agent_id?: number;
  package_id: number;
  network: string;
  package_label: string;
  volume_gb: number;
  beneficiary_phone: string;
  base_price: number;
  sale_price: number;
  agent_profit: number;
  payment_method: string;
  payment_reference?: string;
  status: 'Pending' | 'Processing' | 'Awaiting approval' | 'Delivered' | 'Failed' | 'Refunded';
  fulfillment_source?: string;
  fulfillment_response?: string;
  customer_notice?: string;
  retry_count?: number;
  last_retry_at?: string;
  next_retry_at?: string;
  refund_method?: string;
  refund_reference?: string;
  created_at: string;
}

export interface PaymentGatewayPublic {
  provider: string;
  display_name: string;
  mode: string;
  publicKey?: string;
  hasLiveKeys?: boolean;
  supportsDirectMomo?: boolean;
}

export type ThemeMode = 'white' | 'black' | 'blue';

export interface PublicConfig {
  siteName: string;
  afaPrice: number;
  maturityGoal: number;
  communityWhatsappUrl: string;
  whatsappChannelUrl?: string;
  whatsappChannelPhone?: string;
  supportPhone: string;
  tickerText?: string;
  momoSettings?: {
    network: string;
    number: string;
    accountName: string;
  };
  paymentGateways: PaymentGatewayPublic[];
}

export interface StoreInfo {
  id: number;
  agent_id?: number;
  store_name: string;
  slug: string;
  buy_code: string;
  tagline: string;
  support_whatsapp: string;
  accent_color: string;
  status: string;
  admin_approved: number;
}

export interface NetworkChannelStatus {
  status: 'operational' | 'delayed' | 'degraded' | 'maintenance' | 'outage';
  label: string;
  detail?: string;
}

export interface NetworkMonitorStatus {
  hasAlert: boolean;
  mode?: string;
  overallStatus: 'operational' | 'delayed' | 'degraded' | 'maintenance' | 'outage';
  severity: 'ok' | 'info' | 'warning' | 'critical';
  supplierName: string;
  supplierOrigin?: string;
  supplierReachable?: boolean;
  supplierSpeedNotice?: string;
  sampleDelays?: string[];
  affectedNetworks: string[];
  networks: Record<string, NetworkChannelStatus>;
  headline: string;
  message: string;
  reassurancePoints: string[];
  incidentKey: string;
  checkedAt: string;
  adminDetails?: string;
  rawSignals?: Record<string, any>;
}
