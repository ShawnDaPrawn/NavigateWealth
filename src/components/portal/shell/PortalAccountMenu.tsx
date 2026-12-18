/**
 * The client's initials at the right of the portal's top bar (design: `.av`).
 * Opens the account menu: profile, sign-in and security, the admin for staff,
 * and sign out, which on a phone lives only here.
 *
 * Guidelines refs: §8.7 (same features on both), §8.8 (44px targets)
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { LogOut, Settings, Shield, User } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../auth/AuthContext';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import { initialsOf } from './portalNav';

const ITEM = 'min-h-[44px] cursor-pointer gap-2 text-[14px] text-[#2f3747]';

export function PortalAccountMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);

  if (!user) return null;

  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || 'You';
  const isAdmin = user.role === 'admin' || user.role === 'super_admin';

  const signOut = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      await logout();
      toast.success('You have been signed out');
      navigate('/', { replace: true });
    } catch (error) {
      console.error('Portal sign-out failed:', error);
      toast.error('We could not sign you out. Please try again.');
    } finally {
      setLeaving(false);
    }
  };

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={`${name}, profile and sign out`}
        className="inline-flex size-[44px] shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9] focus-visible:ring-offset-2"
      >
        <span
          aria-hidden="true"
          className="inline-flex size-9 items-center justify-center rounded-full bg-[#0d1626] text-[13px] font-semibold text-[#e3d9c3]"
        >
          {initialsOf(user)}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5 py-2 font-normal">
          <span className="text-[14px] font-semibold text-[#0d1626]">{name}</span>
          {user.email && <span className="truncate text-[13px] text-[#5e6676]">{user.email}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className={ITEM}>
          <Link to="/profile">
            <User aria-hidden="true" className="h-4 w-4" />
            Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={ITEM}>
          <Link to="/security">
            <Shield aria-hidden="true" className="h-4 w-4" />
            Sign-in and security
          </Link>
        </DropdownMenuItem>
        {isAdmin && (
          <DropdownMenuItem asChild className={ITEM}>
            <Link to="/admin">
              <Settings aria-hidden="true" className="h-4 w-4" />
              Admin dashboard
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className={`${ITEM} text-[#b91c1c] focus:text-[#b91c1c]`}
          disabled={leaving}
          onSelect={(event) => {
            event.preventDefault();
            void signOut();
          }}
        >
          <LogOut aria-hidden="true" className="h-4 w-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
