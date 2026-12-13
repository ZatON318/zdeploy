ALTER TABLE "deployments" ADD COLUMN "error_message" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "agent_url" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "agent_token_encrypted" text;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "active_deployment_id" uuid;