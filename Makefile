.PHONY: preflight preflight-live

preflight:
	cd backend && python scripts/preflight.py

preflight-live:
	cd backend && python scripts/preflight.py --live
