.PHONY: help start stop restart clean logs build

help: ## Show this help message
	@echo "BGP Sandbox - Available commands:"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2}'

build: ## Build all Docker images
	docker-compose build
	docker build -t bgp-gobgp-instance -f docker/Dockerfile.gobgp-instance .

start: ## Start the BGP sandbox
	docker-compose up -d
	@echo ""
	@echo "✅ BGP Sandbox started!"
	@echo "   Frontend: http://localhost:3000"
	@echo "   API:      http://localhost:8080"
	@echo ""
	@echo "AS containers will be created automatically when you load the frontend."

stop: ## Stop the BGP sandbox and all AS containers
	@./scripts/cleanup-as-containers.sh
	docker-compose down
	@echo ""
	@echo "✅ All services and AS containers stopped and removed."

restart: ## Restart the BGP sandbox
	docker-compose restart

clean: ## Stop and remove ALL containers (including AS containers)
	docker-compose down
	@./scripts/cleanup-as-containers.sh
	@echo ""
	@echo "✅ All containers removed."

clean-as: ## Remove only AS containers (keep main services running)
	@./scripts/cleanup-as-containers.sh

logs: ## Show logs from all services
	docker-compose logs -f

logs-api: ## Show API logs
	docker-compose logs -f api

logs-frontend: ## Show frontend logs
	docker-compose logs -f frontend

status: ## Show status of all containers
	@echo "Main services:"
	@docker-compose ps
	@echo ""
	@echo "AS containers:"
	@docker ps --filter "name=bgp-as" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
