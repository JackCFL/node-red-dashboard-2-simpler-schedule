<template>
  <div class="simple-scheduler">
    <div class="scheduler-header">
      <h3>{{ nodeName }}</h3>
      <button @click="openAddDialog" class="btn-primary">+ Add Schedule</button>
    </div>

    <div v-if="schedules.length === 0" class="empty-state">
      <p>No schedules configured yet</p>
    </div>

    <div v-else class="schedule-list">
      <div v-for="schedule in schedules" :key="schedule.id" class="schedule-item">
        <div class="schedule-info">
          <div class="schedule-name">{{ schedule.name }}</div>
          <div class="schedule-details">
            <span class="schedule-type">{{ getScheduleTypeLabel(schedule.type) }}</span>
            <span class="schedule-time">{{ getScheduleDetails(schedule) }}</span>
          </div>
        </div>
        
        <div class="schedule-actions">
          <button 
            v-if="schedule.type === 'duration'" 
            @click="triggerSchedule(schedule.id)" 
            :disabled="!schedule.enabled"
            class="btn-icon btn-trigger" 
            :title="schedule.enabled ? 'Trigger Now' : 'Enable schedule to trigger'"
          >
            ▶️
          </button>
          
          <label class="toggle-switch">
            <input 
              type="checkbox" 
              :checked="schedule.enabled" 
              @change="toggleSchedule(schedule.id)"
            />
            <span class="slider"></span>
          </label>
          
          <div class="menu-container">
            <button 
              @click="toggleMenu(schedule.id, $event)" 
              class="btn-icon btn-menu" 
              :ref="'menu-btn-' + schedule.id"
              title="More actions"
            >
              ⋮
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Add/Edit Dialog - Teleported to body to escape stacking context -->
    <Teleport to="body">
      <div v-if="showAddDialog" class="dialog-overlay" @mousedown.self="closeDialog">
        <div class="dialog-content">
        <div class="dialog-header">
          <h3>{{ editingSchedule ? 'Edit Schedule' : 'Add Schedule' }}</h3>
          <button @click="closeDialog" class="btn-close">×</button>
        </div>

        <div class="dialog-body">
          <div class="form-group">
            <label>Name *</label>
            <input 
              v-model="formData.name" 
              type="text" 
              placeholder="Schedule name"
              required
            />
          </div>

          <div class="form-group">
            <label>Type *</label>
            <select v-model="formData.type" @change="onTypeChange">
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="once">One-time</option>
              <option value="timespan">Timespan</option>
              <option value="duration">Duration</option>
            </select>
          </div>

          <!-- One-time: Date picker -->
          <div v-if="formData.type === 'once'" class="form-group">
            <label>Date & Time *</label>
            <input 
              v-model="formData.date" 
              type="datetime-local"
              required
            />
          </div>

          <!-- Daily: Time picker -->
          <div v-if="formData.type === 'daily'" class="form-group">
            <label>Time *</label>
            <input 
              v-model="formData.time" 
              type="time"
              required
            />
          </div>

          <!-- Weekly: Day selector + Start/End Times -->
          <div v-if="formData.type === 'weekly'">
            <div class="form-group">
              <label>Days *</label>
              <div class="day-selector">
                <label v-for="day in daysOfWeek" :key="day.value" class="day-checkbox">
                  <input 
                    type="checkbox" 
                    :value="day.value" 
                    v-model="formData.days"
                  />
                  {{ day.label }}
                </label>
              </div>
              <p class="help-text">The day ticked is the day the window starts. A window that runs past midnight belongs to the day it starts: ticking Tuesday with 9:00 pm to 7:00 am covers Tuesday night until Wednesday morning.</p>
            </div>
            <div class="form-group">
              <label>Start Time *</label>
              <input 
                v-model="formData.startTime" 
                type="time"
                required
              />
            </div>
            <div class="form-group">
              <label>End Time *</label>
              <input 
                v-model="formData.endTime" 
                type="time"
                required
              />
              <p class="help-text">If the end time is earlier than the start time, the schedule runs overnight and ends the next day.</p>
            </div>
          </div>

          <!-- Timespan: Start and End time -->
          <div v-if="formData.type === 'timespan'">
            <div class="form-group">
              <label>Start Time *</label>
              <input 
                v-model="formData.startTime" 
                type="time"
                required
              />
            </div>
            <div class="form-group">
              <label>End Time *</label>
              <input 
                v-model="formData.endTime" 
                type="time"
                required
              />
              <p class="help-text">If the end time is earlier than the start time, the schedule runs overnight and ends the next day.</p>
            </div>
          </div>

          <!-- Duration: Minutes -->
          <div v-if="formData.type === 'duration'" class="form-group">
            <label>Duration (minutes) *</label>
            <input 
              v-model.number="formData.durationMinutes" 
              type="number"
              min="1"
              required
            />
            <p class="help-text">Starts when you press the ▶ button next to the schedule, then switches off by itself when the time is up.</p>
          </div>

          <!-- SIMPLER SCHEDULE FORK: fixed on/off output replaces the payload fields -->
          <div v-if="formData.type === 'daily' || formData.type === 'once'" class="form-group">
            <label>Action *</label>
            <select v-model="formData.action">
              <option value="on">Turn ON</option>
              <option value="off">Turn OFF</option>
            </select>
            <p class="help-text">This stays in effect until another daily or one-time action changes it. For something that switches itself off, use a Weekly or Timespan schedule.</p>
          </div>
          <div v-else class="form-group">
            <p class="help-text">Sends ON when the schedule starts and OFF when it ends.</p>
          </div>

          <div class="form-group">
            <label>
              <input 
                type="checkbox" 
                v-model="formData.enabled"
              />
              Enable schedule
            </label>
          </div>
        </div>

        <div class="dialog-footer">
          <button @click="closeDialog" class="btn-secondary">Cancel</button>
          <button @click="saveSchedule" class="btn-primary">Save</button>
        </div>
        </div>
      </div>
    </Teleport>

    <!-- Overflow Menu - Teleported to body to escape stacking context -->
    <Teleport to="body">
      <div 
        v-if="openMenuId && menuPosition" 
        class="menu-dropdown" 
        :style="{ top: menuPosition.top + 'px', left: menuPosition.left + 'px' }"
      >
        <button 
          v-for="schedule in schedules.filter(s => s.id === openMenuId)" 
          :key="'edit-' + schedule.id"
          @click="editSchedule(schedule)" 
          class="menu-item"
        >
          <span class="menu-icon">✏️</span>
          <span>Edit</span>
        </button>
        <button 
          v-for="schedule in schedules.filter(s => s.id === openMenuId)" 
          :key="'copy-' + schedule.id"
          @click="copySchedule(schedule)" 
          class="menu-item"
        >
          <span class="menu-icon">📋</span>
          <span>Copy</span>
        </button>
        <button 
          @click="deleteSchedule(openMenuId)" 
          class="menu-item menu-item-delete"
        >
          <span class="menu-icon">🗑️</span>
          <span>Delete</span>
        </button>
      </div>
    </Teleport>
  </div>
</template>

<script>
export default {
  name: 'SimpleScheduler',
  inject: {
    $socket: {
      default: null
    }
  },
  props: {
    id: {
      type: String,
      required: true
    },
    props: {
      type: Object,
      default: () => ({})
    },
    state: {
      type: Object,
      default: () => ({})
    }
  },
  computed: {
    socket() {
      // Access injected socket
      return this.$socket
    },
    nodeName() {
      // Get node name from props, fallback to "Schedules"
      return (this.props && this.props.name) || 'Schedules'
    }
  },
  data() {
    return {
      schedules: [],
      showAddDialog: false,
      editingSchedule: null,
      formData: {
        id: null,
        name: '',
        type: 'daily',
        date: null,
        time: '09:00',
        days: [],
        startTime: '09:00',
        endTime: '17:00',
        durationMinutes: 60,
        action: 'on', // 'on' or 'off', used by daily and one-time schedules
        enabled: true
      },
      payloadTypes: [
        { value: 'str', label: 'string' },
        { value: 'num', label: 'number' },
        { value: 'bool', label: 'boolean' },
        { value: 'json', label: 'JSON' }
      ],
      daysOfWeek: [
        { value: 'sunday', label: 'Sunday' },
        { value: 'monday', label: 'Monday' },
        { value: 'tuesday', label: 'Tuesday' },
        { value: 'wednesday', label: 'Wednesday' },
        { value: 'thursday', label: 'Thursday' },
        { value: 'friday', label: 'Friday' },
        { value: 'saturday', label: 'Saturday' }
      ],
      openMenuId: null,
      menuPosition: null
    }
  },
  mounted() {
    // Listen for schedule updates from Node-RED
    if (this.socket) {
      // Listen for messages sent to this widget
      this.socket.on('msg-input:' + this.id, (msg) => {
        if (msg.payload && msg.payload.command === 'schedules-updated') {
          this.schedules = msg.payload.schedules || []
        }
      })
      
      // Listen for widget load event
      this.socket.on('widget-load:' + this.id, (msg) => {
        if (msg && msg.payload && msg.payload.command === 'schedules-updated') {
          this.schedules = msg.payload.schedules || []
        }
      })
      
      // Listen for connection/reconnection events (e.g., after deploy)
      this.socket.on('connect', () => {
        this.requestSchedulesWithRetry()
      })
    }
    
    // Request initial schedules
    this.requestSchedulesWithRetry()
    
    // Add click outside handler to close menu
    document.addEventListener('click', this.handleClickOutside)
  },
  beforeUnmount() {
    document.removeEventListener('click', this.handleClickOutside)
    if (this._retryTimers) {
      this._retryTimers.forEach(t => clearTimeout(t))
    }
    if (this.socket) {
      this.socket.off('msg-input:' + this.id)
      this.socket.off('widget-load:' + this.id)
    }
  },
  methods: {
    requestSchedules() {
      if (this.socket) {
        this.socket.emit('widget-action', this.id, {
          action: 'list',
          payload: null
        })
      }
    },
    requestSchedulesWithRetry() {
      this.requestSchedules()
      const retryDelays = [500, 2000, 5000]
      retryDelays.forEach(delay => {
        const timerId = setTimeout(() => {
          if (this.schedules.length === 0) {
            this.requestSchedules()
          }
        }, delay)
        this._retryTimers = this._retryTimers || []
        this._retryTimers.push(timerId)
      })
    },
    toggleMenu(scheduleId, event) {
      if (this.openMenuId === scheduleId) {
        this.openMenuId = null
        this.menuPosition = null
      } else {
        this.openMenuId = scheduleId
        
        // Calculate position for the dropdown menu
        const button = event.target
        const rect = button.getBoundingClientRect()
        
        // Position below and aligned to right edge of button
        this.menuPosition = {
          top: rect.bottom + 4,
          left: rect.right - 120 // 120px is min-width of menu
        }
      }
    },
    closeMenu() {
      this.openMenuId = null
      this.menuPosition = null
    },
    handleClickOutside(event) {
      // Close menu if clicking outside of menu button or dropdown
      if (!event.target.closest('.menu-container') && !event.target.closest('.menu-dropdown')) {
        this.closeMenu()
      }
    },
    getScheduleTypeLabel(type) {
      const labels = {
        once: 'One-time',
        daily: 'Daily',
        weekly: 'Weekly',
        timespan: 'Timespan',
        duration: 'Duration'
      }
      return labels[type] || type
    },
    getScheduleDetails(schedule) {
      switch (schedule.type) {
        case 'once':
          return new Date(schedule.date).toLocaleString() + ' - ' + this.actionLabel(schedule)
        case 'daily':
          return `Every day at ${schedule.time} - ${this.actionLabel(schedule)}`
        case 'weekly':
          const dayNames = schedule.days.map(d => 
            this.daysOfWeek.find(day => day.value === d)?.label || d
          ).join(', ')
          // Show time or timespan depending on what's configured
          if (schedule.startTime && schedule.endTime) {
            return `${dayNames}: ${schedule.startTime} - ${schedule.endTime}`
          } else {
            return `${dayNames} at ${schedule.time || schedule.startTime || '09:00'}`
          }
        
        case 'timespan':
          return `${schedule.startTime} - ${schedule.endTime}`
        case 'duration':
          return `${schedule.durationMinutes} minutes`
        default:
          return ''
      }
    },
    actionLabel(schedule) {
      return schedule.action === 'off' ? 'Turn OFF' : 'Turn ON'
    },
    onTypeChange() {
      // Reset form data when type changes
      this.formData.days = []
      this.formData.time = '09:00'
      this.formData.startTime = '09:00'
      this.formData.endTime = '17:00'
      this.formData.durationMinutes = 60
    },
    toggleSchedule(scheduleId) {
      const schedule = this.schedules.find(s => s.id === scheduleId)
      if (schedule) {
        const action = schedule.enabled ? 'disable' : 'enable'
        if (this.socket) {
          this.socket.emit('widget-action', this.id, {
            action: action,
            payload: scheduleId
          })
        }
      }
    },
    editSchedule(schedule) {
      this.closeMenu()
      this.editingSchedule = schedule
      this.formData = {
        ...schedule,
        action: schedule.action || 'on'
      }
      // Convert date to datetime-local format
      if (schedule.date) {
        const date = new Date(schedule.date)
        const year = date.getFullYear()
        const month = String(date.getMonth() + 1).padStart(2, '0')
        const day = String(date.getDate()).padStart(2, '0')
        const hours = String(date.getHours()).padStart(2, '0')
        const minutes = String(date.getMinutes()).padStart(2, '0')
        this.formData.date = `${year}-${month}-${day}T${hours}:${minutes}`
      }
      this.showAddDialog = true
    },
    copySchedule(schedule) {
      this.closeMenu()
      const copy = {
        ...schedule,
        id: null,
        name: schedule.name + ' (Copy)',
        action: schedule.action || 'on'
      }
      this.formData = copy
      this.editingSchedule = null
      this.showAddDialog = true
    },
    deleteSchedule(scheduleId) {
      this.closeMenu()
      if (confirm('Are you sure you want to delete this schedule?')) {
        if (this.socket) {
          this.socket.emit('widget-action', this.id, {
            action: 'remove',
            payload: scheduleId
          })
        }
      }
    },
    triggerSchedule(scheduleId) {
      if (this.socket) {
        this.socket.emit('widget-action', this.id, {
          action: 'trigger',
          payload: scheduleId
        })
      }
    },
    saveSchedule() {
      // Validate form
      if (!this.formData.name) {
        alert('Please enter a schedule name')
        return
      }

      // Validate required fields based on schedule type
      if (this.formData.type === 'once' && !this.formData.date) {
        alert('Please select a date and time for the one-time schedule')
        return
      }

      if (this.formData.type === 'weekly' && this.formData.days.length === 0) {
        alert('Please select at least one day for the weekly schedule')
        return
      }

      if ((this.formData.type === 'weekly' || this.formData.type === 'timespan') &&
          this.formData.startTime === this.formData.endTime) {
        alert('The start and end time cannot be the same')
        return
      }

      // Prepare schedule data
      const schedule = {
        ...this.formData
      }

      // Convert datetime-local to ISO string for one-time events
      if (schedule.type === 'once' && schedule.date) {
        schedule.date = new Date(schedule.date).toISOString()
      }

      // Generate ID if new schedule
      if (!schedule.id) {
        schedule.id = 'schedule-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9)
      }

      // Send to Node-RED via socket
      if (this.socket) {
        this.socket.emit('widget-action', this.id, {
          action: this.editingSchedule ? 'update' : 'add',
          payload: schedule
        })
      }

      this.closeDialog()
    },
    getPayloadPlaceholder(type) {
      const placeholders = {
        str: '"text"',
        num: '123',
        bool: 'true',
        json: '{"key":"value"}'
      }
      return placeholders[type] || ''
    },
    getPayloadHelpText(type) {
      const helpTexts = {
        str: 'String value (quotes optional)',
        num: 'Number value (e.g., 123, 45.67)',
        bool: 'Boolean: true or false',
        json: 'JSON object or array: {"key":"value"} or [1,2,3]'
      }
      return helpTexts[type] || ''
    },
    validatePayload(value, type) {
      if (!value && value !== 0 && value !== false) return false
      
      if (type === 'num') {
        return !isNaN(value)
      } else if (type === 'bool') {
        return value === 'true' || value === 'false' || value === true || value === false
      } else if (type === 'json') {
        try {
          JSON.parse(value)
          return true
        } catch (e) {
          return false
        }
      }
      return true // string always valid
    },
    closeDialog() {
      this.showAddDialog = false
      this.editingSchedule = null
      this.formData = {
        id: null,
        name: '',
        type: 'daily',
        date: null,
        time: '09:00',
        days: [],
        startTime: '09:00',
        endTime: '17:00',
        durationMinutes: 60,
        action: 'on', // 'on' or 'off', used by daily and one-time schedules
        enabled: true
      }
    },
    openAddDialog() {
      this.editingSchedule = null
      this.showAddDialog = true
    }
  }
}
</script>

<style scoped>
/* SIMPLER SCHEDULE FORK: colours come from the Dashboard 2.0 (Vuetify) theme variables.
   Each variable is an "r, g, b" triple. The second part is the fallback (the original
   light colours), used if the theme variable is missing. To retheme, change only this block. */
.simple-scheduler,
.dialog-overlay,
.menu-dropdown {
  --ss-primary: var(--v-theme-primary, 25, 118, 210);
  --ss-on-primary: var(--v-theme-on-primary, 255, 255, 255);
  --ss-success: var(--v-theme-success, 76, 175, 80);
  --ss-error: var(--v-theme-error, 220, 53, 69);
  --ss-surface: var(--v-theme-surface, 255, 255, 255);
  --ss-text: var(--v-theme-on-surface, 33, 33, 33);
}

.simple-scheduler {
  font-family: system-ui, -apple-system, sans-serif;
  padding: 16px;
  color: rgb(var(--ss-text));
}

.scheduler-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.scheduler-header h3 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.empty-state {
  text-align: center;
  padding: 40px 20px;
  color: rgba(var(--ss-text), 0.6);
}

.schedule-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.schedule-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  background: rgba(var(--ss-text), 0.05);
  border-radius: 8px;
  border: 1px solid rgba(var(--ss-text), 0.15);
  position: relative;
  overflow: visible;
}

.schedule-info {
  flex: 1;
}

.schedule-name {
  font-weight: 600;
  font-size: 16px;
  margin-bottom: 4px;
}

.schedule-details {
  font-size: 14px;
  color: rgba(var(--ss-text), 0.6);
}

.schedule-type {
  display: inline-block;
  padding: 2px 8px;
  background: rgba(var(--ss-primary), 0.15);
  color: rgb(var(--ss-primary));
  border-radius: 4px;
  margin-right: 8px;
  font-size: 12px;
}

.schedule-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.btn-primary {
  background: rgb(var(--ss-primary));
  color: rgb(var(--ss-on-primary));
  border: none;
  padding: 8px 16px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;
}

.btn-primary:hover {
  filter: brightness(0.9);
}

.btn-secondary {
  background: rgba(var(--ss-text), 0.12);
  color: rgb(var(--ss-text));
  border: none;
  padding: 8px 16px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;
}

.btn-secondary:hover {
  background: rgba(var(--ss-text), 0.2);
}

.toggle-switch {
  position: relative;
  display: inline-block;
  width: 50px;
  height: 24px;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(var(--ss-text), 0.3);
  transition: 0.3s;
  border-radius: 24px;
}

.slider:before {
  position: absolute;
  content: "";
  height: 18px;
  width: 18px;
  left: 3px;
  bottom: 3px;
  background-color: white;
  transition: 0.3s;
  border-radius: 50%;
}

input:checked + .slider {
  background-color: rgb(var(--ss-success));
}

input:checked + .slider:before {
  transform: translateX(26px);
}

.btn-icon {
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
  font-size: 18px;
  padding: 4px 8px;
}

.btn-icon:hover {
  opacity: 0.7;
}

.btn-delete {
  color: rgb(var(--ss-error));
}

.btn-trigger {
  color: rgb(var(--ss-success));
  font-size: 1.1em;
}

.btn-trigger:hover:not(:disabled) {
  filter: brightness(0.85);
  transform: scale(1.2);
}

.btn-trigger:disabled {
  color: rgba(var(--ss-text), 0.3);
  cursor: not-allowed;
  opacity: 0.5;
}

.menu-container {
  position: relative;
}

.btn-menu {
  font-size: 1.3em;
  padding: 0 4px;
  line-height: 1;
}

.menu-dropdown {
  position: fixed;
  background: rgb(var(--ss-surface));
  color: rgb(var(--ss-text));
  border: 1px solid rgba(var(--ss-text), 0.2);
  border-radius: 4px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.15);
  min-width: 120px;
  z-index: 999999;
  overflow: hidden;
}

.menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 10px 12px;
  background: rgb(var(--ss-surface));
  color: rgb(var(--ss-text));
  border: none;
  text-align: left;
  cursor: pointer;
  font-size: 14px;
  transition: background-color 0.2s;
}

.menu-item:hover {
  background-color: rgba(var(--ss-text), 0.08);
}

.menu-item-delete {
  color: rgb(var(--ss-error));
}

.menu-item-delete:hover {
  background-color: rgba(var(--ss-error), 0.1);
}

.menu-icon {
  font-size: 16px;
  width: 20px;
  text-align: center;
}

.dialog-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 999999;
}

.dialog-content {
  background: rgb(var(--ss-surface));
  color: rgb(var(--ss-text));
  border-radius: 8px;
  width: 90%;
  max-width: 500px;
  max-height: 90vh;
  overflow-y: auto;
}

.dialog-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px;
  border-bottom: 1px solid rgba(var(--ss-text), 0.15);
}

.dialog-header h3 {
  margin: 0;
  font-size: 18px;
}

.btn-close {
  background: none;
  border: none;
  color: rgb(var(--ss-text));
  font-size: 28px;
  cursor: pointer;
  padding: 0;
  width: 32px;
  height: 32px;
  line-height: 1;
}

.dialog-body {
  padding: 16px;
}

.dialog-footer {
  padding: 16px;
  border-top: 1px solid rgba(var(--ss-text), 0.15);
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.form-group {
  margin-bottom: 16px;
}

.form-group label {
  display: block;
  margin-bottom: 4px;
  font-weight: 500;
  font-size: 14px;
}

.form-group input[type="text"],
.form-group input[type="time"],
.form-group input[type="number"],
.form-group input[type="datetime-local"],
.form-group select {
  width: 100%;
  padding: 8px;
  background: rgb(var(--ss-surface));
  color: rgb(var(--ss-text));
  border: 1px solid rgba(var(--ss-text), 0.3);
  border-radius: 4px;
  font-size: 14px;
  box-sizing: border-box;
}

.day-selector {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.day-checkbox {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  background: rgba(var(--ss-text), 0.05);
  border: 1px solid rgba(var(--ss-text), 0.2);
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
}

.day-checkbox input[type="checkbox"] {
  cursor: pointer;
}

.help-text {
  font-size: 12px;
  color: rgba(var(--ss-text), 0.6);
  margin: 4px 0 0 0;
}
/* Native time/date picker icons: drawn in the theme text colour instead of the browser's black icon.
   WebKit browsers only (Chrome, Edge, Safari). */
.form-group input[type="time"]::-webkit-calendar-picker-indicator,
.form-group input[type="datetime-local"]::-webkit-calendar-picker-indicator {
  background: rgb(var(--ss-text));
  opacity: 0.7;
  cursor: pointer;
}

.form-group input[type="time"]::-webkit-calendar-picker-indicator {
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z'/%3E%3C/svg%3E") center / 18px no-repeat;
}

.form-group input[type="datetime-local"]::-webkit-calendar-picker-indicator {
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z'/%3E%3C/svg%3E") center / 18px no-repeat;
}
</style>
