import { setIcon } from "obsidian";
import { useEffect, useRef } from "react";

interface IconButtonProps {
	icon: string;
	label: string;
	onClick: () => void;
	disabled?: boolean;
	className?: string;
}

const IconButton = ({
	icon,
	label,
	onClick,
	disabled,
	className = "",
}: IconButtonProps) => {
	const ref = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (ref.current) setIcon(ref.current, icon);
	}, [icon]);
	return (
		<button
			ref={ref}
			type="button"
			className={`clickable-icon ${className}`}
			aria-label={label}
			disabled={disabled}
			onClick={onClick}
		/>
	);
};

export default IconButton;
