export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      call_devices: {
        Row: {
          platform: string
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          platform: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      cancellation_notifications: {
        Row: {
          attempts: number
          created_at: string
          event_key: string
          id: string
          kind: string
          lease_token: string | null
          lease_until: string | null
          payload: NonNullable<Json>
          ride_id: string | null
          sent_at: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          event_key: string
          id?: string
          kind: string
          lease_token?: string | null
          lease_until?: string | null
          payload?: NonNullable<Json>
          ride_id?: string | null
          sent_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          attempts?: number
          created_at?: string
          event_key?: string
          id?: string
          kind?: string
          lease_token?: string | null
          lease_until?: string | null
          payload?: NonNullable<Json>
          ride_id?: string | null
          sent_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      cancellation_operations: {
        Row: {
          actor: string
          amount_cents: number
          attempts: number
          commission_cents: number
          completed_at: string | null
          created_at: string
          driver_cents: number
          driver_id: string | null
          environment: string
          failure: string | null
          fare_snapshot: NonNullable<Json>
          id: string
          lease_token: string | null
          lease_until: string | null
          payment_method: string
          payment_snapshot: NonNullable<Json>
          platform_cost_cents: number
          provider_result: Json | null
          reason: string
          ride_id: string
          rider_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          amount_cents: number
          attempts?: number
          commission_cents: number
          completed_at?: string | null
          created_at?: string
          driver_cents: number
          driver_id?: string | null
          environment: string
          failure?: string | null
          fare_snapshot: NonNullable<Json>
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          payment_method: string
          payment_snapshot: NonNullable<Json>
          platform_cost_cents?: number
          provider_result?: Json | null
          reason: string
          ride_id: string
          rider_id: string
          status?: string
        }
        Update: {
          actor?: string
          amount_cents?: number
          attempts?: number
          commission_cents?: number
          completed_at?: string | null
          created_at?: string
          driver_cents?: number
          driver_id?: string | null
          environment?: string
          failure?: string | null
          fare_snapshot?: NonNullable<Json>
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          payment_method?: string
          payment_snapshot?: NonNullable<Json>
          platform_cost_cents?: number
          provider_result?: Json | null
          reason?: string
          ride_id?: string
          rider_id?: string
          status?: string
        }
        Relationships: []
      }
      cancellation_settings: {
        Row: {
          approach_enabled: boolean
          cash_monitor_enabled: boolean
          commission_monitor_enabled: boolean
          compensation_enabled: boolean
          debt_enabled: boolean
          deviation_thresholds: Json | null
          finance_enabled: boolean
          id: number
          live_authorized: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approach_enabled?: boolean
          cash_monitor_enabled?: boolean
          commission_monitor_enabled?: boolean
          compensation_enabled?: boolean
          debt_enabled?: boolean
          deviation_thresholds?: Json | null
          finance_enabled?: boolean
          id?: number
          live_authorized?: boolean
          updated_at?: string
        }
        Update: {
          approach_enabled?: boolean
          cash_monitor_enabled?: boolean
          commission_monitor_enabled?: boolean
          compensation_enabled?: boolean
          debt_enabled?: boolean
          deviation_thresholds?: Json | null
          finance_enabled?: boolean
          id?: number
          live_authorized?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      card_bookings: {
        Row: {
          created_at: string
          dropoff: NonNullable<Json>
          environment: string
          fare: NonNullable<Json>
          favorite_driver_id: string | null
          id: string
          pickup: NonNullable<Json>
          ride_id: string | null
          rider_id: string
          route: NonNullable<Json>
          status: string
          stripe_session_id: string | null
          vehicle_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dropoff: NonNullable<Json>
          environment: string
          fare: NonNullable<Json>
          favorite_driver_id?: string | null
          id?: string
          pickup: NonNullable<Json>
          ride_id?: string | null
          rider_id: string
          route: NonNullable<Json>
          status?: string
          stripe_session_id?: string | null
          vehicle_type: string
        }
        Update: {
          created_at?: string
          dropoff?: NonNullable<Json>
          environment?: string
          fare?: NonNullable<Json>
          favorite_driver_id?: string | null
          id?: string
          pickup?: NonNullable<Json>
          ride_id?: string | null
          rider_id?: string
          route?: NonNullable<Json>
          status?: string
          stripe_session_id?: string | null
          vehicle_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "card_bookings_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: false
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "card_bookings_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chained_ride_offers: {
        Row: {
          approach_distance_meters: number
          approach_seconds: number
          created_at: string
          current_ride_id: string
          driver_id: string
          eta_refresh_at: string | null
          eta_seconds: number
          offer_expires_at: string | null
          offered_at: string | null
          promoted_at: string | null
          release_reason: string | null
          released_at: string | null
          remaining_seconds: number
          reserved_at: string | null
          ride_id: string
          route_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approach_distance_meters: number
          approach_seconds: number
          created_at?: string
          current_ride_id: string
          driver_id: string
          eta_refresh_at?: string | null
          eta_seconds: number
          offer_expires_at?: string | null
          offered_at?: string | null
          promoted_at?: string | null
          release_reason?: string | null
          released_at?: string | null
          remaining_seconds: number
          reserved_at?: string | null
          ride_id: string
          route_at: string
          updated_at?: string
        }
        Update: {
          approach_distance_meters?: number
          approach_seconds?: number
          created_at?: string
          current_ride_id?: string
          driver_id?: string
          eta_refresh_at?: string | null
          eta_seconds?: number
          offer_expires_at?: string | null
          offered_at?: string | null
          promoted_at?: string | null
          release_reason?: string | null
          released_at?: string | null
          remaining_seconds?: number
          reserved_at?: string | null
          ride_id?: string
          route_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chained_ride_offers_current_ride_id_fkey"
            columns: ["current_ride_id"]
            isOneToOne: false
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chained_ride_offers_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chained_ride_offers_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: false
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
        ]
      }
      chained_ride_settings: {
        Row: {
          allowed_driver_ids: string[]
          delay_grace_seconds: number
          delay_release_seconds: number
          enabled: boolean
          id: number
          max_approach_seconds: number
          max_remaining_seconds: number
          route_max_age_seconds: number
          test_only: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowed_driver_ids?: string[]
          delay_grace_seconds?: number
          delay_release_seconds?: number
          enabled?: boolean
          id?: number
          max_approach_seconds?: number
          max_remaining_seconds?: number
          route_max_age_seconds?: number
          test_only?: boolean
          updated_at?: string
        }
        Update: {
          allowed_driver_ids?: string[]
          delay_grace_seconds?: number
          delay_release_seconds?: number
          enabled?: boolean
          id?: number
          max_approach_seconds?: number
          max_remaining_seconds?: number
          route_max_age_seconds?: number
          test_only?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      connect_bank_events: {
        Row: {
          account_id: string | null
          environment: string
          event_id: string
          event_type: string
          object_id: string
          processed_at: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          environment: string
          event_id: string
          event_type: string
          object_id: string
          processed_at?: string
        }
        Update: {
          account_id?: string | null
          environment?: string
          event_id?: string
          event_type?: string
          object_id?: string
          processed_at?: string
        }
        Relationships: []
      }
      connect_bank_operations: {
        Row: {
          account_id: string
          actual_fee_cents: number | null
          amount_cents: number
          bank_payout_id: string | null
          bank_status: string
          charged_fee_cents: number | null
          created_at: string
          environment: string
          failure: string | null
          fee_transaction_id: string | null
          last_checked_at: string | null
          method: string
          payout_id: string
          reserved_fee_cents: number | null
          transfer_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          actual_fee_cents?: number | null
          amount_cents: number
          bank_payout_id?: string | null
          bank_status?: string
          charged_fee_cents?: number | null
          created_at?: string
          environment: string
          failure?: string | null
          fee_transaction_id?: string | null
          last_checked_at?: string | null
          method: string
          payout_id: string
          reserved_fee_cents?: number | null
          transfer_id?: string | null
        }
        Update: {
          account_id?: string
          actual_fee_cents?: number | null
          amount_cents?: number
          bank_payout_id?: string | null
          bank_status?: string
          charged_fee_cents?: number | null
          created_at?: string
          environment?: string
          failure?: string | null
          fee_transaction_id?: string | null
          last_checked_at?: string | null
          method?: string
          payout_id?: string
          reserved_fee_cents?: number | null
          transfer_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "connect_bank_operations_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: true
            referencedRelation: "payouts"
            referencedColumns: ["id"]
          },
        ]
      }
      connect_disputes: {
        Row: {
          account_id: string
          amount_cents: number
          charge_id: string
          currency: string
          dispute_id: string
          environment: string
          evidence_due_at: string | null
          last_checked_at: string
          reason: string
          status: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string
          amount_cents: number
          charge_id: string
          currency: string
          dispute_id: string
          environment: string
          evidence_due_at?: string | null
          last_checked_at?: string
          reason: string
          status: string
        }
        Update: {
          account_id?: string
          amount_cents?: number
          charge_id?: string
          currency?: string
          dispute_id?: string
          environment?: string
          evidence_due_at?: string | null
          last_checked_at?: string
          reason?: string
          status?: string
        }
        Relationships: []
      }
      connect_payout_settings: {
        Row: {
          id: number
          live_authorized: boolean
        }
        ComputedFields: never
        Insert: {
          id: number
          live_authorized?: boolean
        }
        Update: {
          id?: number
          live_authorized?: boolean
        }
        Relationships: []
      }
      contact_messages: {
        Row: {
          created_at: string
          email: string
          id: string
          message: string
          name: string
          resolved_at: string | null
          status: string
          topic: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          message: string
          name: string
          resolved_at?: string | null
          status?: string
          topic: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          resolved_at?: string | null
          status?: string
          topic?: string
        }
        Relationships: []
      }
      device_restrictions: {
        Row: {
          created_at: string
          debt_id: string
          device_hash: string
          lifted_at: string | null
          rider_id: string
          source: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          debt_id: string
          device_hash: string
          lifted_at?: string | null
          rider_id: string
          source?: string
          status?: string
        }
        Update: {
          created_at?: string
          debt_id?: string
          device_hash?: string
          lifted_at?: string | null
          rider_id?: string
          source?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "device_restrictions_debt_id_fkey"
            columns: ["debt_id"]
            isOneToOne: false
            referencedRelation: "rider_debts"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_applications: {
        Row: {
          created_at: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      driver_day_stats: {
        Row: {
          day: string
          declines: number
          driver_id: string
          earnings: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          day: string
          declines?: number
          driver_id: string
          earnings?: number
          updated_at?: string
        }
        Update: {
          day?: string
          declines?: number
          driver_id?: string
          earnings?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_day_stats_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_destination_modes: {
        Row: {
          activation_id: string | null
          activations: number
          quota_day: string
          target: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          activation_id?: string | null
          activations: number
          quota_day: string
          target?: Json | null
          user_id: string
        }
        Update: {
          activation_id?: string | null
          activations?: number
          quota_day?: string
          target?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_destination_modes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "drivers"
            referencedColumns: ["user_id"]
          },
        ]
      }
      driver_documents: {
        Row: {
          doc_type: string
          document_number: string
          file_name: string
          file_path: string
          id: string
          reference_date: string | null
          rejection_reason: string
          reviewed_at: string | null
          status: string
          uploaded_at: string
          user_id: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          doc_type: string
          document_number?: string
          file_name?: string
          file_path: string
          id?: string
          reference_date?: string | null
          rejection_reason?: string
          reviewed_at?: string | null
          status?: string
          uploaded_at?: string
          user_id: string
          valid_until?: string | null
        }
        Update: {
          doc_type?: string
          document_number?: string
          file_name?: string
          file_path?: string
          id?: string
          reference_date?: string | null
          rejection_reason?: string
          reviewed_at?: string | null
          status?: string
          uploaded_at?: string
          user_id?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "driver_documents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_fraud_cases: {
        Row: {
          cash_warned_at: string | null
          cash_watch_days: NonNullable<Json>
          commission_after_cents: number
          commission_before_cents: number
          commission_total_cents: number
          commission_warned_at: string | null
          driver_id: string
          referred_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cash_warned_at?: string | null
          cash_watch_days?: NonNullable<Json>
          commission_after_cents?: number
          commission_before_cents?: number
          commission_total_cents?: number
          commission_warned_at?: string | null
          driver_id: string
          referred_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          cash_warned_at?: string | null
          cash_watch_days?: NonNullable<Json>
          commission_after_cents?: number
          commission_before_cents?: number
          commission_total_cents?: number
          commission_warned_at?: string | null
          driver_id?: string
          referred_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_fraud_cases_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_fraud_decisions: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          driver_id: string
          id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          driver_id: string
          id?: string
          reason: string
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          driver_id?: string
          id?: string
          reason?: string
        }
        Relationships: []
      }
      driver_fraud_lifetime_totals: {
        Row: {
          after_arrival: number
          before_arrival: number
          by_driver: number
          by_rider: number
          card: number
          cash: number
          cash_arrived: number
          cash_cancelled: number
          driver_id: string
          total: number
        }
        ComputedFields: never
        Insert: {
          after_arrival?: number
          before_arrival?: number
          by_driver?: number
          by_rider?: number
          card?: number
          cash?: number
          cash_arrived?: number
          cash_cancelled?: number
          driver_id: string
          total?: number
        }
        Update: {
          after_arrival?: number
          before_arrival?: number
          by_driver?: number
          by_rider?: number
          card?: number
          cash?: number
          cash_arrived?: number
          cash_cancelled?: number
          driver_id?: string
          total?: number
        }
        Relationships: []
      }
      driver_gold_subscriptions: {
        Row: {
          can_manage: boolean
          cancel_at_period_end: boolean
          driver_id: string
          environment: string
          gold_current_period_end: string | null
          gold_status: string
          gold_trial_ends_at: string | null
          revision: number
          stripe_customer_id: string
          stripe_subscription_id: string | null
          trial_used: boolean
        }
        ComputedFields: never
        Insert: {
          can_manage?: boolean
          cancel_at_period_end?: boolean
          driver_id: string
          environment: string
          gold_current_period_end?: string | null
          gold_status?: string
          gold_trial_ends_at?: string | null
          revision?: number
          stripe_customer_id: string
          stripe_subscription_id?: string | null
          trial_used?: boolean
        }
        Update: {
          can_manage?: boolean
          cancel_at_period_end?: boolean
          driver_id?: string
          environment?: string
          gold_current_period_end?: string | null
          gold_status?: string
          gold_trial_ends_at?: string | null
          revision?: number
          stripe_customer_id?: string
          stripe_subscription_id?: string | null
          trial_used?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "driver_gold_subscriptions_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["user_id"]
          },
        ]
      }
      driver_invitation_claims: {
        Row: {
          claim_expires_at: string
          claim_token_hash: string
          claimed_at: string
          completed_at: string | null
          driver_id: string
          id: string
          invitation_id: string
          rider_id: string | null
        }
        ComputedFields: never
        Insert: {
          claim_expires_at?: string
          claim_token_hash: string
          claimed_at?: string
          completed_at?: string | null
          driver_id: string
          id?: string
          invitation_id: string
          rider_id?: string | null
        }
        Update: {
          claim_expires_at?: string
          claim_token_hash?: string
          claimed_at?: string
          completed_at?: string | null
          driver_id?: string
          id?: string
          invitation_id?: string
          rider_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "driver_invitation_claims_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_invitation_claims_invitation_id_fkey"
            columns: ["invitation_id"]
            isOneToOne: false
            referencedRelation: "driver_private_invitations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_invitation_claims_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_private_invitations: {
        Row: {
          created_at: string
          driver_id: string
          expires_at: string
          id: string
          token_hash: string
          used_at: string | null
          used_by_rider_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          driver_id: string
          expires_at: string
          id?: string
          token_hash: string
          used_at?: string | null
          used_by_rider_id?: string | null
        }
        Update: {
          created_at?: string
          driver_id?: string
          expires_at?: string
          id?: string
          token_hash?: string
          used_at?: string | null
          used_by_rider_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "driver_private_invitations_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_private_invitations_used_by_rider_id_fkey"
            columns: ["used_by_rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_ride_facts: {
        Row: {
          accepted_at: string
          arrived_at: string | null
          cancellation_actor: string | null
          cancellation_reason: string | null
          cancelled_at: string | null
          driver_id: string
          final_status: string
          payment_method: string
          potential_commission_cents: number
          received_commission_cents: number
          ride_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at: string
          arrived_at?: string | null
          cancellation_actor?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          driver_id: string
          final_status: string
          payment_method: string
          potential_commission_cents?: number
          received_commission_cents?: number
          ride_id: string
        }
        Update: {
          accepted_at?: string
          arrived_at?: string | null
          cancellation_actor?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          driver_id?: string
          final_status?: string
          payment_method?: string
          potential_commission_cents?: number
          received_commission_cents?: number
          ride_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_ride_facts_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_vehicle_requests: {
        Row: {
          model: string
          photos: NonNullable<Json>
          plate: string
          reason: string
          reviewed_at: string | null
          specs: Json | null
          status: string
          submitted_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          model?: string
          photos?: NonNullable<Json>
          plate: string
          reason?: string
          reviewed_at?: string | null
          specs?: Json | null
          status?: string
          submitted_at?: string
          user_id: string
        }
        Update: {
          model?: string
          photos?: NonNullable<Json>
          plate?: string
          reason?: string
          reviewed_at?: string | null
          specs?: Json | null
          status?: string
          submitted_at?: string
          user_id?: string
        }
        Relationships: []
      }
      drivers: {
        Row: {
          accepts_classes: string[]
          cash_debt_exempt: boolean
          documents_override: boolean
          id: string
          is_approved: boolean
          is_online: boolean
          is_priority: boolean
          location: Json | null
          payout: NonNullable<Json>
          stats: NonNullable<Json>
          trip_prefs: NonNullable<Json>
          updated_at: string
          user_id: string
          vehicle: NonNullable<Json>
          vehicle_class: string
        }
        ComputedFields: never
        Insert: {
          accepts_classes?: string[]
          cash_debt_exempt?: boolean
          documents_override?: boolean
          id?: string
          is_approved?: boolean
          is_online?: boolean
          is_priority?: boolean
          location?: Json | null
          payout?: NonNullable<Json>
          stats?: NonNullable<Json>
          trip_prefs?: NonNullable<Json>
          updated_at?: string
          user_id: string
          vehicle?: NonNullable<Json>
          vehicle_class?: string
        }
        Update: {
          accepts_classes?: string[]
          cash_debt_exempt?: boolean
          documents_override?: boolean
          id?: string
          is_approved?: boolean
          is_online?: boolean
          is_priority?: boolean
          location?: Json | null
          payout?: NonNullable<Json>
          stats?: NonNullable<Json>
          trip_prefs?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          vehicle?: NonNullable<Json>
          vehicle_class?: string
        }
        Relationships: [
          {
            foreignKeyName: "drivers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      imported_identities: {
        Row: {
          email: string
          mapped_user_id: string | null
          original_id: string
          profile: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          email: string
          mapped_user_id?: string | null
          original_id: string
          profile: NonNullable<Json>
        }
        Update: {
          email?: string
          mapped_user_id?: string | null
          original_id?: string
          profile?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "imported_identities_mapped_user_id_fkey"
            columns: ["mapped_user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      live_activity_start_tokens: {
        Row: {
          device_id: string | null
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          device_id?: string | null
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          device_id?: string | null
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      live_activity_update_tokens: {
        Row: {
          activity_id: string
          device_id: string | null
          ride_id: string
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          device_id?: string | null
          ride_id: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          activity_id?: string
          device_id?: string | null
          ride_id?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      load_test_accounts: {
        Row: {
          created_at: string
          kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          kind: string
          user_id: string
        }
        Update: {
          created_at?: string
          kind?: string
          user_id?: string
        }
        Relationships: []
      }
      payment_checkout_operations: {
        Row: {
          created_at: string
          environment: string
          id: string
          session_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          environment: string
          id: string
          session_id?: string | null
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          environment?: string
          id?: string
          session_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      payment_environment_leases: {
        Row: {
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
        }
        Update: {
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      payment_environment_settings: {
        Row: {
          environment: string
          id: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          environment: string
          id: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          environment?: string
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      payouts: {
        Row: {
          amount: number
          created_at: string
          driver_id: string
          failure: string | null
          fee: number
          id: string
          kind: string
          paid_at: string | null
          provider_id: string | null
          status: string
          week_of: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          driver_id: string
          failure?: string | null
          fee?: number
          id?: string
          kind: string
          paid_at?: string | null
          provider_id?: string | null
          status?: string
          week_of?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          driver_id?: string
          failure?: string | null
          fee?: number
          id?: string
          kind?: string
          paid_at?: string | null
          provider_id?: string | null
          status?: string
          week_of?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payouts_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_sms_limits: {
        Row: {
          bucket: string
          count: number
          key: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          count: number
          key: string
        }
        Update: {
          bucket?: string
          count?: number
          key?: string
        }
        Relationships: []
      }
      phone_verifications: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          phone: string
          scope: string
          sent: boolean
          subject: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id: string
          phone: string
          scope: string
          sent?: boolean
          subject: string
          verified_at?: string | null
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          phone?: string
          scope?: string
          sent?: boolean
          subject?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      pricing_rules: {
        Row: {
          city: string
          is_active: boolean
          rule: NonNullable<Json>
          vehicle_type: string
        }
        ComputedFields: never
        Insert: {
          city?: string
          is_active?: boolean
          rule: NonNullable<Json>
          vehicle_type: string
        }
        Update: {
          city?: string
          is_active?: boolean
          rule?: NonNullable<Json>
          vehicle_type?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar: string
          balance: number
          created_at: string
          id: string
          name: string
          original_id: string | null
          phone: string
          phone_verification_required: boolean
          phone_verified_at: string | null
          rating: NonNullable<Json>
          username: string
        }
        ComputedFields: never
        Insert: {
          avatar?: string
          balance?: number
          created_at?: string
          id: string
          name?: string
          original_id?: string | null
          phone?: string
          phone_verification_required?: boolean
          phone_verified_at?: string | null
          rating?: NonNullable<Json>
          username?: string
        }
        Update: {
          avatar?: string
          balance?: number
          created_at?: string
          id?: string
          name?: string
          original_id?: string | null
          phone?: string
          phone_verification_required?: boolean
          phone_verified_at?: string | null
          rating?: NonNullable<Json>
          username?: string
        }
        Relationships: []
      }
      push_tokens: {
        Row: {
          created_at: string
          platform: string
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          platform?: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ride_approach_anomalies: {
        Row: {
          detected_at: string
          driver_id: string
          evidence: NonNullable<Json>
          reason: string
          ride_id: string
          rider_id: string
        }
        ComputedFields: never
        Insert: {
          detected_at?: string
          driver_id: string
          evidence: NonNullable<Json>
          reason: string
          ride_id: string
          rider_id: string
        }
        Update: {
          detected_at?: string
          driver_id?: string
          evidence?: NonNullable<Json>
          reason?: string
          ride_id?: string
          rider_id?: string
        }
        Relationships: []
      }
      ride_approach_anomaly_history: {
        Row: {
          detected_at: string
          driver_id: string
          evidence: NonNullable<Json>
          id: string
          reason: string
          ride_id: string
          rider_id: string
        }
        ComputedFields: never
        Insert: {
          detected_at: string
          driver_id: string
          evidence: NonNullable<Json>
          id?: string
          reason: string
          ride_id: string
          rider_id: string
        }
        Update: {
          detected_at?: string
          driver_id?: string
          evidence?: NonNullable<Json>
          id?: string
          reason?: string
          ride_id?: string
          rider_id?: string
        }
        Relationships: []
      }
      ride_approach_samples: {
        Row: {
          baseline_route: Json | null
          driver_id: string
          ride_id: string
          samples: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          baseline_route?: Json | null
          driver_id: string
          ride_id: string
          samples?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          baseline_route?: Json | null
          driver_id?: string
          ride_id?: string
          samples?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      ride_archive_access: {
        Row: {
          action: string
          actor: string
          created_at: string
          id: string
          ride_id: string
        }
        ComputedFields: never
        Insert: {
          action?: string
          actor: string
          created_at?: string
          id?: string
          ride_id: string
        }
        Update: {
          action?: string
          actor?: string
          created_at?: string
          id?: string
          ride_id?: string
        }
        Relationships: []
      }
      ride_archives: {
        Row: {
          accounting: NonNullable<Json>
          accounting_expires_at: string
          accounting_sha256: string
          booking: Json | null
          booking_day: string
          contacts: Json | null
          final_status: string
          legal_hold: boolean
          personal_erased_at: string | null
          personal_expires_at: string
          ride_created_at: string
          ride_id: string
          sealed_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          accounting: NonNullable<Json>
          accounting_expires_at: string
          accounting_sha256: string
          booking?: Json | null
          booking_day: string
          contacts?: Json | null
          final_status: string
          legal_hold?: boolean
          personal_erased_at?: string | null
          personal_expires_at: string
          ride_created_at: string
          ride_id: string
          sealed_at?: string
          version?: number
        }
        Update: {
          accounting?: NonNullable<Json>
          accounting_expires_at?: string
          accounting_sha256?: string
          booking?: Json | null
          booking_day?: string
          contacts?: Json | null
          final_status?: string
          legal_hold?: boolean
          personal_erased_at?: string | null
          personal_expires_at?: string
          ride_created_at?: string
          ride_id?: string
          sealed_at?: string
          version?: number
        }
        Relationships: []
      }
      ride_calls: {
        Row: {
          answer: string | null
          answered_at: string | null
          callee_id: string
          caller_id: string
          created_at: string
          ended_at: string | null
          id: string
          offer: string | null
          ride_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          answered_at?: string | null
          callee_id: string
          caller_id: string
          created_at?: string
          ended_at?: string | null
          id?: string
          offer?: string | null
          ride_id: string
          status?: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          callee_id?: string
          caller_id?: string
          created_at?: string
          ended_at?: string | null
          id?: string
          offer?: string | null
          ride_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ride_calls_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: false
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
        ]
      }
      ride_compensation_funding: {
        Row: {
          compensation_id: string
          created_at: string
          driver_earnings_cents: number
          original_total_cents: number
          platform_commission_cents: number
          ride_id: string
          rider_discount_cents: number
        }
        ComputedFields: never
        Insert: {
          compensation_id: string
          created_at?: string
          driver_earnings_cents: number
          original_total_cents: number
          platform_commission_cents: number
          ride_id: string
          rider_discount_cents: number
        }
        Update: {
          compensation_id?: string
          created_at?: string
          driver_earnings_cents?: number
          original_total_cents?: number
          platform_commission_cents?: number
          ride_id?: string
          rider_discount_cents?: number
        }
        Relationships: []
      }
      rider_compensations: {
        Row: {
          created_at: string
          excluded_driver_id: string
          id: string
          rate: number
          reserved_booking_id: string | null
          rider_id: string
          source_ride_id: string
          status: string
          used_at: string | null
          used_ride_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          excluded_driver_id: string
          id?: string
          rate?: number
          reserved_booking_id?: string | null
          rider_id: string
          source_ride_id: string
          status?: string
          used_at?: string | null
          used_ride_id?: string | null
        }
        Update: {
          created_at?: string
          excluded_driver_id?: string
          id?: string
          rate?: number
          reserved_booking_id?: string | null
          rider_id?: string
          source_ride_id?: string
          status?: string
          used_at?: string | null
          used_ride_id?: string | null
        }
        Relationships: []
      }
      rider_debt_events: {
        Row: {
          actor: string | null
          amount_cents: number
          created_at: string
          debt_id: string
          id: string
          kind: string
          provider_ref: string | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          amount_cents?: number
          created_at?: string
          debt_id: string
          id?: string
          kind: string
          provider_ref?: string | null
          reason?: string
        }
        Update: {
          actor?: string | null
          amount_cents?: number
          created_at?: string
          debt_id?: string
          id?: string
          kind?: string
          provider_ref?: string | null
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "rider_debt_events_debt_id_fkey"
            columns: ["debt_id"]
            isOneToOne: false
            referencedRelation: "rider_debts"
            referencedColumns: ["id"]
          },
        ]
      }
      rider_debts: {
        Row: {
          advanced_cents: number
          captured_cents: number
          created_at: string
          environment: string
          final_cents: number
          id: string
          initial_cents: number
          kind: string
          regularization_fee_cents: number | null
          regularization_fee_source: string | null
          repaid_cents: number
          ride_id: string
          rider_id: string
          settled_at: string | null
          status: string
          stripe_refs: NonNullable<Json>
          rider_debt_due_cents: number | null
        }
        ComputedFields: "rider_debt_due_cents"
        Insert: {
          advanced_cents: number
          captured_cents: number
          created_at?: string
          environment: string
          final_cents: number
          id?: string
          initial_cents: number
          kind?: string
          regularization_fee_cents?: number | null
          regularization_fee_source?: string | null
          repaid_cents?: number
          ride_id: string
          rider_id: string
          settled_at?: string | null
          status?: string
          stripe_refs?: NonNullable<Json>
        }
        Update: {
          advanced_cents?: number
          captured_cents?: number
          created_at?: string
          environment?: string
          final_cents?: number
          id?: string
          initial_cents?: number
          kind?: string
          regularization_fee_cents?: number | null
          regularization_fee_source?: string | null
          repaid_cents?: number
          ride_id?: string
          rider_id?: string
          settled_at?: string | null
          status?: string
          stripe_refs?: NonNullable<Json>
        }
        Relationships: []
      }
      rider_devices: {
        Row: {
          device_hash: string
          last_seen_at: string
          rider_id: string
        }
        ComputedFields: never
        Insert: {
          device_hash: string
          last_seen_at?: string
          rider_id: string
        }
        Update: {
          device_hash?: string
          last_seen_at?: string
          rider_id?: string
        }
        Relationships: []
      }
      rider_favorite_drivers: {
        Row: {
          created_at: string
          driver_id: string
          rider_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          driver_id: string
          rider_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          driver_id?: string
          rider_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rider_favorite_drivers_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rider_favorite_drivers_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rider_payment_methods: {
        Row: {
          brand: string
          created_at: string
          environment: string | null
          exp_month: number
          exp_year: number
          id: string
          is_default: boolean
          last4: string
          stripe_payment_method_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brand: string
          created_at?: string
          environment?: string | null
          exp_month: number
          exp_year: number
          id?: string
          is_default?: boolean
          last4: string
          stripe_payment_method_id: string
          user_id: string
        }
        Update: {
          brand?: string
          created_at?: string
          environment?: string | null
          exp_month?: number
          exp_year?: number
          id?: string
          is_default?: boolean
          last4?: string
          stripe_payment_method_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rider_payment_methods_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rider_scheduled_requests: {
        Row: {
          adjustment_consent: boolean
          created_at: string
          dropoff_address: string
          estimated_price: number | null
          favorite_driver_id: string | null
          id: string
          kind: string
          local_time: string | null
          payment_method: string | null
          pickup_address: string
          rider_id: string
          scheduled_at: string | null
          status: string
          timezone: string
          transport_number: string | null
          transport_type: string | null
          weekday: number | null
        }
        ComputedFields: never
        Insert: {
          adjustment_consent?: boolean
          created_at?: string
          dropoff_address: string
          estimated_price?: number | null
          favorite_driver_id?: string | null
          id?: string
          kind: string
          local_time?: string | null
          payment_method?: string | null
          pickup_address: string
          rider_id: string
          scheduled_at?: string | null
          status?: string
          timezone?: string
          transport_number?: string | null
          transport_type?: string | null
          weekday?: number | null
        }
        Update: {
          adjustment_consent?: boolean
          created_at?: string
          dropoff_address?: string
          estimated_price?: number | null
          favorite_driver_id?: string | null
          id?: string
          kind?: string
          local_time?: string | null
          payment_method?: string | null
          pickup_address?: string
          rider_id?: string
          scheduled_at?: string | null
          status?: string
          timezone?: string
          transport_number?: string | null
          transport_type?: string | null
          weekday?: number | null
        }
        Relationships: []
      }
      rides: {
        Row: {
          accepted_at: string | null
          arrived_at: string | null
          cancellation_v2: Json | null
          compensation_id: string | null
          completed_at: string | null
          created_at: string
          declined: string[]
          destination_activation_id: string | null
          destination_driver_id: string | null
          dispatch_phase: string | null
          dispatch_windows: Json | null
          driver_id: string | null
          dropoff: NonNullable<Json>
          fare: NonNullable<Json>
          favorite_driver_id: string | null
          favorite_free_cancellation: boolean | null
          favorite_wait_accepted: boolean | null
          id: string
          is_test: boolean
          live_route: Json | null
          load_test: boolean
          messages: NonNullable<Json>
          offer_driver_id: string | null
          offer_expires_at: string | null
          original_id: string | null
          payment: NonNullable<Json>
          pickup: NonNullable<Json>
          pin: string
          rating: NonNullable<Json>
          rider_id: string
          rider_rating: number | null
          route: NonNullable<Json>
          status: string
          vehicle_type: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          arrived_at?: string | null
          cancellation_v2?: Json | null
          compensation_id?: string | null
          completed_at?: string | null
          created_at?: string
          declined?: string[]
          destination_activation_id?: string | null
          destination_driver_id?: string | null
          dispatch_phase?: string | null
          dispatch_windows?: Json | null
          driver_id?: string | null
          dropoff: NonNullable<Json>
          fare: NonNullable<Json>
          favorite_driver_id?: string | null
          favorite_free_cancellation?: boolean | null
          favorite_wait_accepted?: boolean | null
          id?: string
          is_test?: boolean
          live_route?: Json | null
          load_test?: boolean
          messages?: NonNullable<Json>
          offer_driver_id?: string | null
          offer_expires_at?: string | null
          original_id?: string | null
          payment?: NonNullable<Json>
          pickup: NonNullable<Json>
          pin: string
          rating?: NonNullable<Json>
          rider_id: string
          rider_rating?: number | null
          route: NonNullable<Json>
          status?: string
          vehicle_type: string
        }
        Update: {
          accepted_at?: string | null
          arrived_at?: string | null
          cancellation_v2?: Json | null
          compensation_id?: string | null
          completed_at?: string | null
          created_at?: string
          declined?: string[]
          destination_activation_id?: string | null
          destination_driver_id?: string | null
          dispatch_phase?: string | null
          dispatch_windows?: Json | null
          driver_id?: string | null
          dropoff?: NonNullable<Json>
          fare?: NonNullable<Json>
          favorite_driver_id?: string | null
          favorite_free_cancellation?: boolean | null
          favorite_wait_accepted?: boolean | null
          id?: string
          is_test?: boolean
          live_route?: Json | null
          load_test?: boolean
          messages?: NonNullable<Json>
          offer_driver_id?: string | null
          offer_expires_at?: string | null
          original_id?: string | null
          payment?: NonNullable<Json>
          pickup?: NonNullable<Json>
          pin?: string
          rating?: NonNullable<Json>
          rider_id?: string
          rider_rating?: number | null
          route?: NonNullable<Json>
          status?: string
          vehicle_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "rides_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rides_favorite_driver_id_fkey"
            columns: ["favorite_driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rides_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      road_alert_votes: {
        Row: {
          alert_id: string
          created_at: string
          driver_id: string
          present: boolean
        }
        ComputedFields: never
        Insert: {
          alert_id: string
          created_at?: string
          driver_id: string
          present: boolean
        }
        Update: {
          alert_id?: string
          created_at?: string
          driver_id?: string
          present?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "road_alert_votes_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "road_alerts"
            referencedColumns: ["id"]
          },
        ]
      }
      road_alerts: {
        Row: {
          confirmations: number
          created_at: string
          denials: number
          id: string
          is_permanent: boolean
          kind: string
          last_confirmed_at: string
          lat: number
          lng: number
          reported_by: string
          validated_by_admin: boolean
        }
        ComputedFields: never
        Insert: {
          confirmations?: number
          created_at?: string
          denials?: number
          id?: string
          is_permanent?: boolean
          kind: string
          last_confirmed_at?: string
          lat: number
          lng: number
          reported_by: string
          validated_by_admin?: boolean
        }
        Update: {
          confirmations?: number
          created_at?: string
          denials?: number
          id?: string
          is_permanent?: boolean
          kind?: string
          last_confirmed_at?: string
          lat?: number
          lng?: number
          reported_by?: string
          validated_by_admin?: boolean
        }
        Relationships: []
      }
      sd_fleet_drivers: {
        Row: {
          accepted: boolean
          driver_id: string
          fleet_id: string
          previous_vehicle: Json | null
        }
        ComputedFields: never
        Insert: {
          accepted?: boolean
          driver_id: string
          fleet_id: string
          previous_vehicle?: Json | null
        }
        Update: {
          accepted?: boolean
          driver_id?: string
          fleet_id?: string
          previous_vehicle?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "sd_fleet_drivers_fleet_id_fkey"
            columns: ["fleet_id"]
            isOneToOne: false
            referencedRelation: "sd_fleets"
            referencedColumns: ["id"]
          },
        ]
      }
      sd_fleet_files: {
        Row: {
          content: string
          expiry: string | null
          filename: string
          fleet_id: string
          kind: string
          reason: string | null
          review: string
          submitted_at: string
        }
        ComputedFields: never
        Insert: {
          content: string
          expiry?: string | null
          filename: string
          fleet_id: string
          kind: string
          reason?: string | null
          review?: string
          submitted_at?: string
        }
        Update: {
          content?: string
          expiry?: string | null
          filename?: string
          fleet_id?: string
          kind?: string
          reason?: string | null
          review?: string
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sd_fleet_files_fleet_id_fkey"
            columns: ["fleet_id"]
            isOneToOne: false
            referencedRelation: "sd_fleets"
            referencedColumns: ["id"]
          },
        ]
      }
      sd_fleet_news: {
        Row: {
          created_at: string
          fleet_id: string | null
          id: number
          message: string
          read_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fleet_id?: string | null
          id?: never
          message: string
          read_at?: string | null
        }
        Update: {
          created_at?: string
          fleet_id?: string | null
          id?: never
          message?: string
          read_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sd_fleet_news_fleet_id_fkey"
            columns: ["fleet_id"]
            isOneToOne: false
            referencedRelation: "sd_fleets"
            referencedColumns: ["id"]
          },
        ]
      }
      sd_fleet_shifts: {
        Row: {
          driver_id: string
          ended_at: string | null
          fleet_id: string
          id: number
          started_at: string
          vehicle: string
        }
        ComputedFields: never
        Insert: {
          driver_id: string
          ended_at?: string | null
          fleet_id: string
          id?: never
          started_at?: string
          vehicle: string
        }
        Update: {
          driver_id?: string
          ended_at?: string | null
          fleet_id?: string
          id?: never
          started_at?: string
          vehicle?: string
        }
        Relationships: [
          {
            foreignKeyName: "sd_fleet_shifts_fleet_id_fkey"
            columns: ["fleet_id"]
            isOneToOne: false
            referencedRelation: "sd_fleets"
            referencedColumns: ["id"]
          },
        ]
      }
      sd_fleet_trips: {
        Row: {
          fleet_id: string
          ride_id: string
          vehicle_label: string | null
        }
        ComputedFields: never
        Insert: {
          fleet_id: string
          ride_id: string
          vehicle_label?: string | null
        }
        Update: {
          fleet_id?: string
          ride_id?: string
          vehicle_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sd_fleet_trips_fleet_id_fkey"
            columns: ["fleet_id"]
            isOneToOne: false
            referencedRelation: "sd_fleets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sd_fleet_trips_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: true
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
        ]
      }
      sd_fleet_vehicles: {
        Row: {
          driver_id: string | null
          fleet_id: string
          id: string
          model: string
          photos: NonNullable<Json>
          plate: string
          reason: string
          reviewed_at: string | null
          specs: Json | null
          status: string
          submitted_at: string
        }
        ComputedFields: never
        Insert: {
          driver_id?: string | null
          fleet_id: string
          id?: string
          model: string
          photos?: NonNullable<Json>
          plate: string
          reason?: string
          reviewed_at?: string | null
          specs?: Json | null
          status?: string
          submitted_at?: string
        }
        Update: {
          driver_id?: string | null
          fleet_id?: string
          id?: string
          model?: string
          photos?: NonNullable<Json>
          plate?: string
          reason?: string
          reviewed_at?: string | null
          specs?: Json | null
          status?: string
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sd_fleet_vehicles_fleet_id_driver_id_fkey"
            columns: ["fleet_id", "driver_id"]
            isOneToOne: false
            referencedRelation: "sd_fleet_drivers"
            referencedColumns: ["fleet_id", "driver_id"]
          },
          {
            foreignKeyName: "sd_fleet_vehicles_fleet_id_fkey"
            columns: ["fleet_id"]
            isOneToOne: false
            referencedRelation: "sd_fleets"
            referencedColumns: ["id"]
          },
        ]
      }
      sd_fleets: {
        Row: {
          cash_max_per_ride: number | null
          id: string
          name: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          cash_max_per_ride?: number | null
          id?: string
          name: string
          owner_id: string
        }
        Update: {
          cash_max_per_ride?: number | null
          id?: string
          name?: string
          owner_id?: string
        }
        Relationships: []
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          role: string
          user_id: string
        }
        Update: {
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      vtc_regulation_checks: {
        Row: {
          added: Json | null
          changed_at: string | null
          checked_at: string | null
          error: string | null
          hash: string | null
          id: string
          ok: boolean | null
          removed: Json | null
          reviewed_at: string | null
          sentences: Json | null
        }
        ComputedFields: never
        Insert: {
          added?: Json | null
          changed_at?: string | null
          checked_at?: string | null
          error?: string | null
          hash?: string | null
          id: string
          ok?: boolean | null
          removed?: Json | null
          reviewed_at?: string | null
          sentences?: Json | null
        }
        Update: {
          added?: Json | null
          changed_at?: string | null
          checked_at?: string | null
          error?: string | null
          hash?: string | null
          id?: string
          ok?: boolean | null
          removed?: Json | null
          reviewed_at?: string | null
          sentences?: Json | null
        }
        Relationships: []
      }
      wallet_transactions: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          id: string
          note: string
          provider_id: string | null
          ride_id: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after: number
          created_at?: string
          id?: string
          note?: string
          provider_id?: string | null
          ride_id?: string | null
          type: string
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          id?: string
          note?: string
          provider_id?: string | null
          ride_id?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_transactions_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: false
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      withdrawal_requests: {
        Row: {
          amount: number
          created_at: string
          debit: number
          driver_id: string
          fee: number
          id: string
          notification_email_sent: boolean
          notification_push_sent: boolean
          notify_attempts: number
          notify_next_at: string
          payout_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          withdrawal_json: Json | null
        }
        ComputedFields: "withdrawal_json"
        Insert: {
          amount: number
          created_at?: string
          debit: number
          driver_id: string
          fee: number
          id?: string
          notification_email_sent?: boolean
          notification_push_sent?: boolean
          notify_attempts?: number
          notify_next_at?: string
          payout_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          amount?: number
          created_at?: string
          debit?: number
          driver_id?: string
          fee?: number
          id?: string
          notification_email_sent?: boolean
          notification_push_sent?: boolean
          notify_attempts?: number
          notify_next_at?: string
          payout_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "withdrawal_requests_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "withdrawal_requests_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: true
            referencedRelation: "payouts"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_driver_application: {
        Args: { p_admin_id: string; p_user_id: string }
        Returns: undefined
      }
      acquire_payment_environment: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      admin_delete_account: { Args: { _user: string }; Returns: Json }
      admin_ride_archive: {
        Args: { _actor: string; _ride: string }
        Returns: Json
      }
      admin_ride_index: {
        Args: {
          _actor: string
          _from: string
          _limit: number
          _offset: number
          _status: string
          _to: string
        }
        Returns: Json
      }
      admin_rider_debt_action: {
        Args: {
          _action: string
          _admin: string
          _amount_cents: number
          _debt: string
          _reason: string
        }
        Returns: Json
      }
      apply_rider_debt_payment: {
        Args: {
          _amount_cents: number
          _debt: string
          _provider: string
          _rider: string
        }
        Returns: Json
      }
      apply_verified_phone: {
        Args: { p_id: string; p_phone: string; p_user: string }
        Returns: Json
      }
      approve_connect_withdrawal: {
        Args: { _actor: string; _environment: string; _request: string }
        Returns: Json
      }
      approve_withdrawal: {
        Args: { _actor: string; _request: string }
        Returns: Json
      }
      cancel_ride_long_approach: {
        Args: { _ride: string; _rider: string }
        Returns: undefined
      }
      cancel_ride_no_show: {
        Args: { _driver: string; _ride: string }
        Returns: undefined
      }
      check_phone_sms: {
        Args: {
          p_code_hash: string
          p_id: string
          p_scope: string
          p_subject: string
        }
        Returns: Json
      }
      claim_cancellation_operation: {
        Args: { _id: string }
        Returns: {
          actor: string
          amount_cents: number
          attempts: number
          commission_cents: number
          completed_at: string | null
          created_at: string
          driver_cents: number
          driver_id: string | null
          environment: string
          failure: string | null
          fare_snapshot: NonNullable<Json>
          id: string
          lease_token: string | null
          lease_until: string | null
          payment_method: string
          payment_snapshot: NonNullable<Json>
          platform_cost_cents: number
          provider_result: Json | null
          reason: string
          ride_id: string
          rider_id: string
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "cancellation_operations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      claim_chained_eta_refresh: {
        Args: { _driver: string; _ride: string }
        Returns: {
          approach_distance_meters: number
          approach_seconds: number
          created_at: string
          current_ride_id: string
          driver_id: string
          eta_refresh_at: string | null
          eta_seconds: number
          offer_expires_at: string | null
          offered_at: string | null
          promoted_at: string | null
          release_reason: string | null
          released_at: string | null
          remaining_seconds: number
          reserved_at: string | null
          ride_id: string
          route_at: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "chained_ride_offers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      claim_uber_random_addresses: {
        Args: {
          p_dropoff_key: string
          p_dropoff_lat: number
          p_dropoff_lng: number
          p_dropoff_name: string
          p_pickup_key: string
          p_pickup_lat: number
          p_pickup_lng: number
          p_pickup_name: string
        }
        Returns: boolean
      }
      consume_rider_compensation: {
        Args: { _booking: string; _compensation: string; _ride: string }
        Returns: undefined
      }
      create_payout: {
        Args: {
          _amount: number
          _driver: string
          _fee: number
          _kind: string
          _week?: string
        }
        Returns: string
      }
      decline_destination_offer: {
        Args: { _driver: string; _expires: string; _ride: string }
        Returns: boolean
      }
      decline_ride_offer: {
        Args: { _driver: string; _ride: string }
        Returns: undefined
      }
      destination_reached: {
        Args: { fix: Json; target: Json }
        Returns: boolean
      }
      dispatch_pool_snapshot: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      driver_offer_context: {
        Args: { p_driver: string; p_load_test: boolean; p_ride?: string }
        Returns: Json
      }
      driver_ping_context: { Args: { p_driver: string }; Returns: Json }
      finish_cancellation_operation: {
        Args: { _id: string; _lease: string; _result: Json }
        Returns: {
          actor: string
          amount_cents: number
          attempts: number
          commission_cents: number
          completed_at: string | null
          created_at: string
          driver_cents: number
          driver_id: string | null
          environment: string
          failure: string | null
          fare_snapshot: NonNullable<Json>
          id: string
          lease_token: string | null
          lease_until: string | null
          payment_method: string
          payment_snapshot: NonNullable<Json>
          platform_cost_cents: number
          provider_result: Json | null
          reason: string
          ride_id: string
          rider_id: string
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "cancellation_operations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      finish_connect_bank_operation: {
        Args: {
          _bank: string
          _failure: string
          _fee: number
          _fee_ref: string
          _payout: string
          _status: string
          _transfer: string
        }
        Returns: undefined
      }
      finish_payout: {
        Args: {
          _failure?: string
          _id: string
          _ok: boolean
          _provider?: string
        }
        Returns: undefined
      }
      finish_withdrawal_request: { Args: { _request: string }; Returns: Json }
      fraud_admin_decision: {
        Args: {
          _action: string
          _admin: string
          _driver: string
          _reason: string
        }
        Returns: undefined
      }
      fraud_driver_summary: { Args: { _driver: string }; Returns: Json }
      has_role: { Args: { _role: string; _user_id: string }; Returns: boolean }
      individual_dispatch_offer_open: {
        Args: {
          _declined: string[]
          _driver: string
          _now: string
          _windows: Json
        }
        Returns: boolean
      }
      manage_favorite_driver: {
        Args: {
          p_action: string
          p_confirm_replacement?: boolean
          p_driver_id: string
        }
        Returns: Json
      }
      pending_withdrawal_notifications: {
        Args: { _limit: number }
        Returns: Json[]
      }
      prepare_confirmed_ride_cancellation: {
        Args: {
          _actor: string
          _environment: string
          _expected: number
          _reason: string
          _ride: string
        }
        Returns: {
          actor: string
          amount_cents: number
          attempts: number
          commission_cents: number
          completed_at: string | null
          created_at: string
          driver_cents: number
          driver_id: string | null
          environment: string
          failure: string | null
          fare_snapshot: NonNullable<Json>
          id: string
          lease_token: string | null
          lease_until: string | null
          payment_method: string
          payment_snapshot: NonNullable<Json>
          platform_cost_cents: number
          provider_result: Json | null
          reason: string
          ride_id: string
          rider_id: string
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "cancellation_operations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      prepare_ride_cancellation: {
        Args: {
          _actor: string
          _environment: string
          _reason: string
          _ride: string
        }
        Returns: {
          actor: string
          amount_cents: number
          attempts: number
          commission_cents: number
          completed_at: string | null
          created_at: string
          driver_cents: number
          driver_id: string | null
          environment: string
          failure: string | null
          fare_snapshot: NonNullable<Json>
          id: string
          lease_token: string | null
          lease_until: string | null
          payment_method: string
          payment_snapshot: NonNullable<Json>
          platform_cost_cents: number
          provider_result: Json | null
          reason: string
          ride_id: string
          rider_id: string
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "cancellation_operations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      promote_chained_ride: { Args: { _driver: string }; Returns: Json }
      purge_cancellation_data: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      purge_cancellation_history: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      purge_expired_personal_data: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      record_withdrawal_notifications: {
        Args: { _email_ok: boolean; _push_ok: boolean; _request: string }
        Returns: undefined
      }
      refresh_rider_debt_restrictions: {
        Args: { _rider: string }
        Returns: undefined
      }
      reject_withdrawal: {
        Args: { _actor: string; _request: string }
        Returns: Json
      }
      release_chained_ride: {
        Args: {
          _cancel?: boolean
          _driver: string
          _reason: string
          _ride: string
        }
        Returns: Json
      }
      request_connect_withdrawal: {
        Args: {
          _debit: number
          _driver: string
          _environment: string
          _fee: number
        }
        Returns: Json
      }
      request_context: { Args: { p_user: string }; Returns: Json }
      request_withdrawal: {
        Args: { _debit: number; _driver: string; _fee: number }
        Returns: Json
      }
      reserve_chained_ride: {
        Args: { _current: string; _driver: string; _ride: string }
        Returns: Json
      }
      reserve_phone_sms: {
        Args: {
          p_code_hash: string
          p_id: string
          p_phone: string
          p_requester: string
          p_scope: string
          p_subject: string
        }
        Returns: Json
      }
      reserve_rider_compensation: {
        Args: { _booking: string; _rider: string }
        Returns: {
          created_at: string
          excluded_driver_id: string
          id: string
          rate: number
          reserved_booking_id: string | null
          rider_id: string
          source_ride_id: string
          status: string
          used_at: string | null
          used_ride_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "rider_compensations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ride_driver_card: { Args: { p_driver: string }; Returns: Json }
      rider_debt_due_cents: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["rider_debts"]["Row"],
            Database["public"]["Tables"]["rider_debts"]["ComputedFields"]
          >
        }
        Returns: number
      }
      sd_fleet: { Args: { action?: string; payload?: Json }; Returns: Json }
      sd_fleet_desk: { Args: { action: string; p?: Json }; Returns: Json }
      sd_refresh_shift: { Args: { who: string }; Returns: undefined }
      sd_review_fleet_file: {
        Args: { action: string; p?: Json }
        Returns: Json
      }
      set_driver_destination: {
        Args: { p_action: string; p_driver: string; p_target?: Json }
        Returns: Json
      }
      set_payment_environment: {
        Args: { _admin: string; _environment: string; _expected: string }
        Returns: string
      }
      settle_authorized_card_ride: {
        Args: { _actor: string; _bank_result: Json; _id: string }
        Returns: Json
      }
      settle_card_ride_with_advance: {
        Args: { _actor: string; _bank_result: Json; _id: string }
        Returns: Json
      }
      settle_compensated_ride: {
        Args: { _actor: string; _bank_result: Json; _id: string }
        Returns: Json
      }
      settle_connect_bank_fee: { Args: { _payout: string }; Returns: undefined }
      settle_ride: { Args: { _actor: string; _id: string }; Returns: Json }
      uber_benchmark_hourly_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          average: number
          count: number
          hour: string
          product: string
        }[]
      }
      wallet_entry: {
        Args: {
          _amount: number
          _provider?: string
          _ride?: string
          _type: string
          _user: string
        }
        Returns: number
      }
      withdrawal_json: {
        Args: {
          w: Omit<
            Database["public"]["Tables"]["withdrawal_requests"]["Row"],
            Database["public"]["Tables"]["withdrawal_requests"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      withdrawal_request_state: { Args: { _driver: string }; Returns: Json }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
