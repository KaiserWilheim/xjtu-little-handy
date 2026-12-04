import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import AppTabBar from '../components/AppTabBar';
import ProfileScreen from '../screens/ProfileScreen';
import ScheduleScreen from '../screens/ScheduleScreen';
import TimetableScreen from '../screens/TimetableScreen';

const Tab = createBottomTabNavigator();

export default function RootTabs() {
  return (
    <Tab.Navigator
      initialRouteName="Schedule"
      screenOptions={{ headerShown: false, lazy: false }}
      tabBar={(props) => <AppTabBar {...props} />}
    >
      <Tab.Screen name="Schedule" component={ScheduleScreen} />
      <Tab.Screen name="Timetable" component={TimetableScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}
