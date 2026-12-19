export function formatShortDate(timestamp: number): string {
	const date = new Date(timestamp);
	const now = new Date();
	const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
	const sevenDaysAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;

	if (timestamp >= startOfToday) {
		return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
	}
	if (timestamp >= startOfYesterday) {
		return 'Yesterday';
	}
	if (timestamp >= sevenDaysAgo) {
		return date.toLocaleDateString([], { weekday: 'long' });
	}
	if (date.getFullYear() === now.getFullYear()) {
		return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
	}
	return date.toLocaleDateString([], { year: '2-digit', month: 'numeric', day: 'numeric' });
}

export function formatFullDate(timestamp: number): string {
	const date = new Date(timestamp);
	const datePart = date.toLocaleDateString([], {
		year: 'numeric',
		month: 'long',
		day: 'numeric'
	});
	const timePart = date.toLocaleTimeString([], {
		hour: 'numeric',
		minute: '2-digit'
	});
	return `${datePart} at ${timePart}`;
}

export function daysRemainingInTrash(deletedAt: number): number {
	const elapsedDays = Math.floor((Date.now() - deletedAt) / (24 * 60 * 60 * 1000));
	return Math.max(0, 30 - elapsedDays);
}
