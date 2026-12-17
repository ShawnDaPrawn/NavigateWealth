import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  Home,
  Package,
  FileText,
  Bot,
  MessageSquare,
  PenLine,
  History,
  User,
  LogOut,
} from 'lucide-react';
import { NAV_STYLES } from '../portal/portal-theme';
import { AskVascoBar } from '../portal/vasco/AskVascoBar';
import { useCommunications } from '../client/communication/hooks/useCommunications';
import { deriveInboxStats } from '../client/communication/utils';
import { Button } from '../ui/button';
import { useAuth } from '../auth/AuthContext';
import { toast } from 'sonner';

export function DashboardNavigation() {
  const location = useLocation();
  const navigate = useNavigate();
  const styles = NAV_STYLES;
  const { logout } = useAuth();
  const { data: communications = [] } = useCommunications();
  const unreadCount = deriveInboxStats(communications).unread;
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);

  const navItems = [
    {
      path: '/dashboard',
      label: 'Home',
      icon: Home,
    },
    {
      path: '/products-services-dashboard',
      label: 'Policies',
      icon: Package,
    },
    {
      path: '/transactions-documents',
      label: 'Documents',
      icon: FileText,
    },
    {
      path: '/ai-advisor',
      label: 'Ask Vasco',
      icon: Bot,
    },
    {
      path: '/communication',
      label: 'Messages',
      icon: MessageSquare,
    },
    {
      path: '/e-signatures',
      label: 'E‑Signatures',
      icon: PenLine,
    },
    {
      path: '/history',
      label: 'History',
      icon: History,
    },
    {
      path: '/profile',
      label: 'Profile',
      icon: User,
    },
  ];

  const isActive = (path: string) => {
    // Profile group: highlight for /profile, /security
    if (path === '/profile') {
      return ['/profile', '/security'].includes(location.pathname);
    }
    return location.pathname === path;
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;

    try {
      setIsLoggingOut(true);
      await logout();
      toast.success('You have been successfully logged out');
      navigate('/', { replace: true });
    } catch (error) {
      console.error('Dashboard logout error:', error);
      toast.error('Failed to log out. Please try again.');
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <nav className={styles.wrapper} aria-label="Dashboard navigation">
      <div className={styles.container}>
        <div className="flex items-center gap-2">
          <div className="flex flex-1 space-x-1 md:space-x-2 overflow-x-auto scrollbar-hide">
            {navItems.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={`${styles.linkBase} ${
                  isActive(item.path) ? styles.linkActive : styles.linkInactive
                }`}
                aria-current={isActive(item.path) ? 'page' : undefined}
              >
                <item.icon className={styles.iconClass} />
                <span className={styles.labelClass}>{item.label}</span>
                {item.path === '/communication' && unreadCount > 0 && (
                  <span className="ml-1 inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 text-[10px] font-bold rounded-full bg-purple-600 text-white leading-none">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </Link>
            ))}
          </div>

          <AskVascoBar />

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="md:hidden min-h-[44px] shrink-0 border-white/10 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
            <span className="ml-2">Logout</span>
          </Button>
        </div>
      </div>
    </nav>
  );
}
