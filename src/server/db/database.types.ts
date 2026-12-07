export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      bookings: {
        Row: {
          cancel_token: string;
          cancelled_at: string | null;
          created_at: string;
          customer_id: string | null;
          customer_name: string | null;
          customer_phone: string | null;
          duration_min: number;
          end_at: string;
          id: string;
          price_gel: number;
          reminder_sent_at: string | null;
          service_id: string;
          shop_id: string;
          source: string;
          staff_id: string;
          start_at: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          cancel_token?: string;
          cancelled_at?: string | null;
          created_at?: string;
          customer_id?: string | null;
          customer_name?: string | null;
          customer_phone?: string | null;
          duration_min: number;
          end_at: string;
          id?: string;
          price_gel: number;
          reminder_sent_at?: string | null;
          service_id: string;
          shop_id: string;
          source: string;
          staff_id: string;
          start_at: string;
          status?: string;
        };
        Update: {
          cancel_token?: string;
          cancelled_at?: string | null;
          created_at?: string;
          customer_id?: string | null;
          customer_name?: string | null;
          customer_phone?: string | null;
          duration_min?: number;
          end_at?: string;
          id?: string;
          price_gel?: number;
          reminder_sent_at?: string | null;
          service_id?: string;
          shop_id?: string;
          source?: string;
          staff_id?: string;
          start_at?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bookings_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_service_id_shop_id_fkey";
            columns: ["service_id", "shop_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id", "shop_id"];
          },
          {
            foreignKeyName: "bookings_staff_id_shop_id_fkey";
            columns: ["staff_id", "shop_id"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id", "shop_id"];
          },
        ];
      };
      customer_sessions: {
        Row: {
          created_at: string;
          customer_id: string;
          expires_at: string;
          id: string;
          last_used_at: string;
          shop_id: string;
          token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          customer_id: string;
          expires_at: string;
          id?: string;
          last_used_at?: string;
          shop_id: string;
          token_hash: string;
        };
        Update: {
          created_at?: string;
          customer_id?: string;
          expires_at?: string;
          id?: string;
          last_used_at?: string;
          shop_id?: string;
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_sessions_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_sessions_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
        ];
      };
      customers: {
        Row: {
          created_at: string;
          id: string;
          name: string | null;
          phone: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name?: string | null;
          phone: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string | null;
          phone?: string;
        };
        Relationships: [];
      };
      job_heartbeats: {
        Row: {
          job: string;
          last_ok_at: string;
        };
        ComputedFields: never;
        Insert: {
          job: string;
          last_ok_at: string;
        };
        Update: {
          job?: string;
          last_ok_at?: string;
        };
        Relationships: [];
      };
      otp_codes: {
        Row: {
          attempts: number;
          code_hash: string;
          consumed_at: string | null;
          created_at: string;
          expires_at: string;
          id: string;
          phone: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          code_hash: string;
          consumed_at?: string | null;
          created_at?: string;
          expires_at: string;
          id?: string;
          phone: string;
        };
        Update: {
          attempts?: number;
          code_hash?: string;
          consumed_at?: string | null;
          created_at?: string;
          expires_at?: string;
          id?: string;
          phone?: string;
        };
        Relationships: [];
      };
      platform_admins: {
        Row: {
          created_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      rate_limits: {
        Row: {
          count: number;
          key: string;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          count?: number;
          key: string;
          window_start: string;
        };
        Update: {
          count?: number;
          key?: string;
          window_start?: string;
        };
        Relationships: [];
      };
      services: {
        Row: {
          active: boolean;
          created_at: string;
          duration_min: number;
          id: string;
          name: string;
          price_gel: number;
          shop_id: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          duration_min: number;
          id?: string;
          name: string;
          price_gel: number;
          shop_id: string;
          sort_order?: number;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          duration_min?: number;
          id?: string;
          name?: string;
          price_gel?: number;
          shop_id?: string;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "services_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
        ];
      };
      shop_members: {
        Row: {
          created_at: string;
          role: string;
          shop_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          role?: string;
          shop_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          role?: string;
          shop_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shop_members_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
        ];
      };
      shops: {
        Row: {
          address: string | null;
          created_at: string;
          custom_domain: string | null;
          custom_domain_checked_at: string | null;
          custom_domain_message: string | null;
          custom_domain_status: string | null;
          id: string;
          logo_url: string | null;
          name: string;
          phone: string | null;
          settings: NonNullable<Json>;
          slug: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          created_at?: string;
          custom_domain?: string | null;
          custom_domain_checked_at?: string | null;
          custom_domain_message?: string | null;
          custom_domain_status?: string | null;
          id?: string;
          logo_url?: string | null;
          name: string;
          phone?: string | null;
          settings?: NonNullable<Json>;
          slug: string;
          status?: string;
        };
        Update: {
          address?: string | null;
          created_at?: string;
          custom_domain?: string | null;
          custom_domain_checked_at?: string | null;
          custom_domain_message?: string | null;
          custom_domain_status?: string | null;
          id?: string;
          logo_url?: string | null;
          name?: string;
          phone?: string | null;
          settings?: NonNullable<Json>;
          slug?: string;
          status?: string;
        };
        Relationships: [];
      };
      staff: {
        Row: {
          active: boolean;
          created_at: string;
          id: string;
          name: string;
          photo_url: string | null;
          shop_id: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          id?: string;
          name: string;
          photo_url?: string | null;
          shop_id: string;
          sort_order?: number;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          id?: string;
          name?: string;
          photo_url?: string | null;
          shop_id?: string;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "staff_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_services: {
        Row: {
          service_id: string;
          shop_id: string;
          staff_id: string;
        };
        ComputedFields: never;
        Insert: {
          service_id: string;
          shop_id: string;
          staff_id: string;
        };
        Update: {
          service_id?: string;
          shop_id?: string;
          staff_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_services_service_id_shop_id_fkey";
            columns: ["service_id", "shop_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id", "shop_id"];
          },
          {
            foreignKeyName: "staff_services_staff_id_shop_id_fkey";
            columns: ["staff_id", "shop_id"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id", "shop_id"];
          },
        ];
      };
      time_off: {
        Row: {
          created_at: string;
          end_at: string;
          id: string;
          reason: string | null;
          shop_id: string;
          staff_id: string;
          start_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          end_at: string;
          id?: string;
          reason?: string | null;
          shop_id: string;
          staff_id: string;
          start_at: string;
        };
        Update: {
          created_at?: string;
          end_at?: string;
          id?: string;
          reason?: string | null;
          shop_id?: string;
          staff_id?: string;
          start_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_off_staff_id_shop_id_fkey";
            columns: ["staff_id", "shop_id"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id", "shop_id"];
          },
        ];
      };
      working_hours: {
        Row: {
          end_time: string;
          id: string;
          shop_id: string;
          staff_id: string;
          start_time: string;
          weekday: number;
        };
        ComputedFields: never;
        Insert: {
          end_time: string;
          id?: string;
          shop_id: string;
          staff_id: string;
          start_time: string;
          weekday: number;
        };
        Update: {
          end_time?: string;
          id?: string;
          shop_id?: string;
          staff_id?: string;
          start_time?: string;
          weekday?: number;
        };
        Relationships: [
          {
            foreignKeyName: "working_hours_staff_id_shop_id_fkey";
            columns: ["staff_id", "shop_id"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id", "shop_id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      admin_remove_owner: { Args: { p_shop_id: string; p_user_id: string }; Returns: string };
      admin_shop_overview: {
        Args: Record<PropertyKey, never>;
        Returns: {
          last_30_days: number;
          shop_id: string;
          total: number;
          upcoming: number;
        }[];
      };
      admin_shop_owners: {
        Args: { p_shop_id?: string };
        Returns: {
          email: string;
          last_sign_in_at: string;
          password_set: boolean;
          shop_id: string;
          user_id: string;
        }[];
      };
      admin_user_by_email: {
        Args: { p_email: string };
        Returns: {
          is_platform_admin: boolean;
          password_set: boolean;
          shop_ids: string[];
          user_id: string;
        }[];
      };
      cancel_booking_by_token: {
        Args: { p_shop_id: string; p_token: string };
        Returns: {
          cancel_token: string;
          cancelled_at: string | null;
          created_at: string;
          customer_id: string | null;
          customer_name: string | null;
          customer_phone: string | null;
          duration_min: number;
          end_at: string;
          id: string;
          price_gel: number;
          reminder_sent_at: string | null;
          service_id: string;
          shop_id: string;
          source: string;
          staff_id: string;
          start_at: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bookings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      claim_due_reminders: {
        Args: { p_limit?: number };
        Returns: {
          booking_id: string;
          cancel_token: string;
          customer_phone: string;
          service_name: string;
          shop_custom_domain: string;
          shop_id: string;
          shop_name: string;
          shop_slug: string;
          staff_name: string;
          start_at: string;
        }[];
      };
      cleanup_expired: { Args: Record<PropertyKey, never>; Returns: Json };
      create_booking: {
        Args: {
          p_customer_id?: string;
          p_customer_name?: string;
          p_customer_phone?: string;
          p_service_id: string;
          p_shop_id: string;
          p_source: string;
          p_staff_id: string;
          p_start_at: string;
        };
        Returns: {
          cancel_token: string;
          cancelled_at: string | null;
          created_at: string;
          customer_id: string | null;
          customer_name: string | null;
          customer_phone: string | null;
          duration_min: number;
          end_at: string;
          id: string;
          price_gel: number;
          reminder_sent_at: string | null;
          service_id: string;
          shop_id: string;
          source: string;
          staff_id: string;
          start_at: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bookings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      has_shop_access: { Args: { p_shop_id: string }; Returns: boolean };
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_reserved_slug: { Args: { p_slug: string }; Returns: boolean };
      otp_verify: { Args: { p_code_hash: string; p_phone: string }; Returns: string };
      rate_limit_hit: {
        Args: { p_key: string; p_max: number; p_window_seconds: number };
        Returns: boolean;
      };
      set_staff_services: {
        Args: { p_service_ids: string[]; p_staff_id: string };
        Returns: undefined;
      };
      set_working_hours: { Args: { p_ranges: Json; p_staff_id: string }; Returns: undefined };
      shop_settings_valid: { Args: { s: Json }; Returns: boolean };
      trigger_reminder_job: { Args: Record<PropertyKey, never>; Returns: number };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const;
